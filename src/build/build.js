'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const cliLock = require('../cli/cliLock');
const boardData = require('../board/boardData');
const boardSelection = require('../board/boardSelection');
const portSelection = require('../board/portSelection');
const portWatcher = require('../board/portWatcher');
const uploadMethod = require('../board/uploadMethod');
const monitor = require('../monitor/monitor');
const intellisense = require('./intellisense');
const memoryUsage = require('./memoryUsage');
const problems = require('./problems');
const buildOutput = require('./buildOutput');
const {
    ShownInOutputError,
    confirmOrCancel,
    requireSuccess,
    showNotificationProgress,
} = require('../common/commandFlow');

const { l10n } = vscode;

const STATUS_MESSAGE_MILLISECONDS = 5000;


const build = async (project, { upload = false, programmer = false } = {}) => {
    // Saved before the rename, otherwise VS Code would write unsaved changes back under the old name
    await vscode.workspace.saveAll(false);
    await ensureSketchName(project);

    const usesProgrammer = programmer || (upload && await uploadMethod.needsProgrammerForUpload(project));
    const port = upload ? await selectPortIfMissing(project, { allowNoPort: usesProgrammer }) : '';
    const programmerId = usesProgrammer ? await boardSelection.selectProgrammerIdIfMissing(project) : '';
    const args = createCompileArgs(project, {
        upload,
        port,
        programmerId,
    });
    const action = upload ? l10n.t('Upload') : l10n.t('Compile');

    await cliLock.runExclusively(action, async () => {
        cli.output.clear();
        await runHook(project, project.config.prebuild);
        await runCompiler(project, args, action, upload);
        await runHook(project, project.config.postbuild);
    });

    updateIntelliSense(project);
    showDone(project, upload ? l10n.t('uploaded') : l10n.t('compiled'));
};

const burnBootloader = async (project) => {
    const port = await selectPortIfMissing(project, { allowNoPort: true });
    const programmer = await boardSelection.selectProgrammerIdIfMissing(project);
    const boardName = boardData.getBoardName(project.config.board);
    const action = l10n.t('Burn Bootloader');
    const programmerText = port
        ? l10n.t('Programmer {0} on {1}.', programmer, port)
        : l10n.t('Programmer {0}.', programmer);

    await confirmOrCancel(
        l10n.t('Burn the bootloader to {0}?', boardName),
        `${programmerText} ${l10n.t('Writes the fuses from the board options and erases the chip.')}`,
        action,
    );

    const args = [
        'burn-bootloader',
        '-b',
        project.fqbn,
        ...createPortArgs(port),
        '-P',
        programmer,
        '--verbose',
    ];

    await cliLock.runExclusively(action, async () => {
        cli.output.clear();
        await runCli(project, args, action, { usesPort: true });
    });

    showDone(project, l10n.t('bootloader burned'));
};


// arduino-cli requires the main file to be named like its folder (folder\folder.ino)
const ensureSketchName = async (project) => {
    const { sketchFile } = project;
    const hasSketchFile = Boolean(sketchFile) && fs.existsSync(sketchFile);

    if (!hasSketchFile) {
        throw new Error(l10n.t('Sketch "{0}" not found ({1}).', project.config.sketch ?? '', project.file));
    }

    const currentName = path.basename(sketchFile);
    const requiredName = `${path.basename(project.sketchDir)}.ino`;
    // Windows and macOS ignore the case of file names, Linux does not
    const isNamedCorrectly = process.platform === 'linux'
        ? currentName === requiredName
        : currentName.toLowerCase() === requiredName.toLowerCase();

    if (isNamedCorrectly) {
        return;
    }

    await confirmOrCancel(
        l10n.t('arduino-cli requires the main file to be named like its folder: {0} → {1}.', currentName, requiredName),
        undefined,
        l10n.t('Rename'),
    );

    const requiredFile = path.join(project.sketchDir, requiredName);

    if (fs.existsSync(requiredFile)) {
        throw new Error(l10n.t('{0} already exists.', requiredFile));
    }

    fs.renameSync(sketchFile, requiredFile);
    project.setSketchFile(requiredFile);
};

const createCompileArgs = (project, { upload, port, programmerId }) => {
    const args = [
        'compile',
        '-b',
        project.fqbn,
        '--build-path',
        project.buildDir,
        ...project.buildProperties,
    ];

    if (upload) {
        args.push('-u', ...createPortArgs(port));
    }

    if (programmerId) {
        args.push('-P', programmerId);
    }

    args.push(...buildOutput.getOutputMode().args);
    args.push(project.sketchDir);

    return args;
};

const createPortArgs = (port) => {
    return port ? ['-p', port] : [];
};

const selectPortIfMissing = async (project, { allowNoPort }) => {
    const { port: savedPort } = project.config;
    const connectedPorts = savedPort ? await loadConnectedPorts() : [];
    const isConnected = connectedPorts.some((detectedPort) => detectedPort.port.address === savedPort);

    if (isConnected) {
        return savedPort;
    }

    return portSelection.selectPort(project, { allowNoPort });
};

// Right after the start the watcher does not know the ports yet, the status bar then counts a saved port as there.
// An upload must not rely on that, it waits until the ports are known.
const loadConnectedPorts = () => {
    const knownPorts = portWatcher.getPorts();

    if (knownPorts) {
        return knownPorts;
    }

    return showNotificationProgress(l10n.t('Searching for ports…'), () => portWatcher.detectPorts());
};

const runHook = async (project, hookCommand) => {
    if (!hookCommand) {
        return;
    }

    const runShellCommand = (progress, cancellationToken) => {
        return cli.runShellCommand(hookCommand, project.dir, cancellationToken);
    };
    const title = `${project.name}: ${hookCommand}`;
    const isSuccessful = await showNotificationProgress(title, runShellCommand, { isCancellable: true });

    requireSuccess(isSuccessful, hookCommand);
};

// A cancelled build compiled only a part of the sketch, the problems and usage of the last build stay
const runCompiler = async (project, args, action, upload) => {
    const outputChunks = [];
    const saveBuildResults = () => {
        const compilerOutput = outputChunks.join('');

        problems.reportProblems(project, compilerOutput);
        memoryUsage.saveUsageFromOutput(project, compilerOutput);
    };

    try {
        await runCli(project, args, action, {
            usesPort: upload,
            extraEnv: memoryUsage.ENGLISH_OUTPUT_ENV,
            showLine: buildOutput.getOutputMode().showLine,
            onOutput: (text) => {
                outputChunks.push(text);
            },
        });
    } catch (error) {
        const isCancelled = error instanceof vscode.CancellationError;

        if (!isCancelled) {
            saveBuildResults();
        }

        throw error;
    }

    saveBuildResults();
};

const runCli = async (project, args, action, { usesPort, ...options }) => {
    const monitorToReopen = usesPort ? await monitor.suspendMonitor() : null;

    try {
        const isSuccessful = await cli.runWithProgress(args, {
            cwd: project.dir,
            title: `${project.name}: ${action}`,
            ...options,
        });

        requireBuildSuccess(project, isSuccessful, action);
    } finally {
        monitor.resumeMonitor(monitorToReopen);
    }
};

// The output is open and shows why it failed, the status bar says it like a success
const requireBuildSuccess = (project, isSuccessful, action) => {
    if (isSuccessful) {
        return;
    }

    const failedText = l10n.t('{0} failed', action);

    showStatus(`$(error) ${project.name}: ${failedText}`);
    throw new ShownInOutputError(failedText);
};

const updateIntelliSense = (project) => {
    try {
        intellisense.updateCppProperties(project);
    } catch (error) {
        cli.output.appendLine(`IntelliSense: ${error.message}`);
    }
};

const showDone = (project, text) => {
    showStatus(`$(check) ${project.name}: ${text}`);
};

const showStatus = (statusText) => {
    vscode.window.setStatusBarMessage(statusText, STATUS_MESSAGE_MILLISECONDS);
};

module.exports = {
    build,
    burnBootloader,
};
