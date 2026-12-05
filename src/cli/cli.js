'use strict';

const vscode = require('vscode');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { getSetting } = require('../common/settings');
const { showNotificationProgress } = require('../common/commandFlow');
const { OutputFilter } = require('./outputFilter');
const { ProgressMessage } = require('./progressMessage');
const cliLock = require('./cliLock');
const cliProcess = require('./cliProcess');
const { logRun, logStart } = require('./cliLog');

const { l10n } = vscode;

const execFile = promisify(childProcess.execFile);

const CLI_EXE_NAME = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
const MAX_JSON_BYTES = 512 * 1024 * 1024;
const PROGRESS_INTERVAL_MILLISECONDS = 1000;
const QUERY_TIMEOUT_MINUTES = 3;

const output = vscode.window.createOutputChannel('SoT for Arduino');
const runningQueries = new Set();
const timedOutQueries = new WeakSet();

let queryDelay = Promise.resolve();


// Typed by hand the setting may start with "~" or be relative, arduino-cli needs an absolute folder
const getRoot = () => {
    const root = getSetting('root') || '';

    if (!root) {
        return '';
    }

    const homeDir = os.homedir();
    const expandedRoot = root.replace(/^~(?=$|[\\/])/, homeDir);

    return path.isAbsolute(expandedRoot) ? expandedRoot : path.join(homeDir, expandedRoot);
};

const getDirs = () => {
    const root = getRoot();

    return {
        root,
        cli: path.join(root, 'cli', CLI_EXE_NAME),
        config: path.join(root, 'arduino-cli.yaml'),
        data: path.join(root, 'boards'),
        downloads: path.join(root, 'downloads'),
        libraries: path.join(root, 'libraries'),
    };
};

const getCliEnv = () => {
    const dirs = getDirs();

    return {
        ...process.env,
        ARDUINO_DIRECTORIES_DATA: dirs.data,
        ARDUINO_DIRECTORIES_USER: dirs.root,
        ARDUINO_DIRECTORIES_DOWNLOADS: dirs.downloads,
        ARDUINO_DIRECTORIES_BUILTIN_LIBRARIES: path.join(dirs.data, 'libraries'),
        ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false',
    };
};

// Every query waits for the catalog update (see waitForBackgroundTask).
// The background task itself has to use runCommand, waiting for itself would never end.
// Without a background task the query starts at once, so waitForQueries sees it immediately.
const runJson = async (args, cwd) => {
    const jsonArgs = [
        ...args,
        '--format',
        'json',
    ];

    await queryDelay;

    if (cliLock.isBackgroundTaskRunning()) {
        await cliLock.waitForBackgroundTask();
    }

    const stdout = await runCommand(jsonArgs, cwd);

    return JSON.parse(stdout);
};

// The limit of execFile would end only arduino-cli, its board discoveries would keep running.
const runCommand = async (args, cwd) => {
    const options = {
        env: getCliEnv(),
        cwd,
        maxBuffer: MAX_JSON_BYTES,
        windowsHide: true,
    };
    const query = execFile(getDirs().cli, withConfig(args), options);
    const timeLimit = setTimeout(() => {
        timedOutQueries.add(query);
        cliProcess.stopProcess(query.child);
    }, QUERY_TIMEOUT_MINUTES * 60 * 1000);

    runningQueries.add(query);

    try {
        const { stdout } = await logRun(args, query);

        return stdout;
    } catch (error) {
        throw new Error(describeCliError(error, args, timedOutQueries.has(query)));
    } finally {
        clearTimeout(timeLimit);
        runningQueries.delete(query);
    }
};

const describeCliError = (error, args, isTimedOut) => {
    if (isTimedOut) {
        return l10n.t('arduino-cli did not answer within {0} minutes: {1}', QUERY_TIMEOUT_MINUTES, args.join(' '));
    }

    const message = error.stderr || error.stdout || error.message;

    return message.trim();
};

// Every arduino-cli start loads all installed platforms, queries at the same time delay the first port report.
// Measured with ESP32 and RP2040 installed: 5 s alone, up to 28 s together with the catalog queries.
const delayQueriesUntil = (promise) => {
    queryDelay = promise;
};

// Delayed queries continue first, they wait on the same promise and are then counted as running
const waitForQueries = async () => {
    await queryDelay;

    while (runningQueries.size > 0) {
        await Promise.allSettled(runningQueries);
    }
};

const runWithProgress = (args, { cwd, title, extraEnv = {}, onOutput = () => { }, showLine }) => {
    output.show(true);
    output.appendLine(`\n> arduino-cli ${args.join(' ')}`);

    const task = (progress, cancellationToken) => {
        const run = {
            args,
            cwd,
            extraEnv,
            onOutput,
            outputFilter: new OutputFilter(showLine),
            progressMessage: new ProgressMessage(progress),
            cancellationToken,
        };

        return runCliWithProgress(run);
    };

    return showNotificationProgress(title, task, { isCancellable: true });
};

const spawnCli = (args) => {
    logStart(args);

    return cliProcess.spawnTextProcess(getDirs().cli, withConfig(args), {
        env: getCliEnv(),
        windowsHide: true,
    });
};

const runShellCommand = (shellCommand, cwd, cancellationToken) => {
    output.appendLine(`\n> ${shellCommand}`);

    return cliProcess.runProcess({
        command: shellCommand,
        args: [],
        options: {
            cwd,
            shell: true,
            env: getCliEnv(),
            windowsHide: true,
        },
        onText: (text) => {
            output.append(text);
        },
        cancellationToken,
    });
};

// arduino-cli colors its output even without a terminal, the output channel would show the escape codes
const withConfig = (args) => {
    return [
        ...args,
        '--config-file',
        getDirs().config,
        '--no-color',
    ];
};

const runCliWithProgress = async (run) => {
    const { args, cwd, extraEnv, onOutput, outputFilter, progressMessage, cancellationToken } = run;
    const appendOutput = (text) => {
        output.append(outputFilter.filterText(text));
        onOutput(text);
        progressMessage.rememberLastLine(text);
    };
    const progressTimer = setInterval(progressMessage.report, PROGRESS_INTERVAL_MILLISECONDS);
    const processOptions = {
        env: {
            ...getCliEnv(),
            ...extraEnv,
        },
        cwd,
        windowsHide: true,
    };

    try {
        const cliRun = cliProcess.runProcess({
            command: getDirs().cli,
            args: withConfig(args),
            options: processOptions,
            onText: appendOutput,
            cancellationToken,
        });

        return await logRun(args, cliRun);
    } catch (error) {
        removePartialExtractionsAfterCancel(args, error);
        throw error;
    } finally {
        clearInterval(progressTimer);
        output.append(outputFilter.flush());
    }
};

// A cancelled installation leaves half-extracted packages in <boards>\tmp.
const removePartialExtractionsAfterCancel = (args, error) => {
    const tmpDir = path.join(getDirs().data, 'tmp');
    const [, subcommand] = args;
    const isCancelledInstallation = error instanceof vscode.CancellationError && subcommand === 'install';

    const hasLeftovers = isCancelledInstallation && fs.existsSync(tmpDir);

    if (!hasLeftovers) {
        return;
    }

    output.appendLine(l10n.t('Cancelled, removing partially extracted files.'));

    const leftovers = fs.readdirSync(tmpDir).filter((name) => name.startsWith('package-'));
    const removeOptions = {
        recursive: true,
        force: true,
    };

    Promise.allSettled(leftovers.map((leftover) => fs.promises.rm(path.join(tmpDir, leftover), removeOptions)));
};

module.exports = {
    CLI_EXE_NAME,
    output,
    getRoot,
    getDirs,
    getCliEnv,
    runJson,
    runCommand,
    waitForQueries,
    delayQueriesUntil,
    runWithProgress,
    spawnCli,
    stopProcess: cliProcess.stopProcess,
    runShellCommand,
};
