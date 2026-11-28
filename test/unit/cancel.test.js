'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { PassThrough } = require('stream');
const { EventEmitter } = require('events');
const { state, stub, check, src } = require('../support/toolkit');
const {
    createProjectDir,
    createTempDir,
    openProject,
    readJsonFile,
    removeDir,
    runAsCommand,
} = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const createCancelAtOnce = () => {
    const cancellationToken = {
        isCancellationRequested: false,
        onCancellationRequested: (cancel) => {
            setTimeout(() => {
                cancellationToken.isCancellationRequested = true;
                cancel();
            }, 0);
        },
    };

    return cancellationToken;
};

const createRunningProcess = () => {
    const runningProcess = new EventEmitter();

    runningProcess.stdout = new PassThrough();
    runningProcess.stderr = new PassThrough();
    runningProcess.kill = () => {
        runningProcess.emit('close', null);
    };

    return runningProcess;
};

const waitUntil = async (condition) => {
    for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

const stubCancelledProgress = (progressOptions = []) => {
    stub(childProcess, 'spawn', createRunningProcess);
    stub(vscode.window, 'withProgress', (options, task) => {
        progressOptions.push(options);
        return task({ report: () => { } }, createCancelAtOnce());
    });
};


const cancelIsSilent = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM3',
    });
    const project = openProject(dir);
    const afterwardsRuns = [];

    stub(src('cli/cli.js'), 'runJson', async () => {
        const unknownBoardOnCom7 = {
            port: { address: 'COM7' },
            matching_boards: [],
        };

        return { detected_ports: [unknownBoardOnCom7] };
    });

    await runAsCommand(() => src('board/boardSelection.js').selectPort(project), () => {
        afterwardsRuns.push('runAfterwards');
    });

    check('ESC: no message shown', state.said.length === 0, state.said.join(' | '));
    check('ESC: arduino.json unchanged', readJsonFile(project.file).port === 'COM3');
    check('ESC: runAfterwards still runs', afterwardsRuns.length === 1);

    removeDir(dir);
};

const cancelProgressIsSilent = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM3',
    });
    const resumedMonitors = [];
    const progressOptions = [];

    stubCancelledProgress(progressOptions);
    stub(src('monitor/monitor.js'), 'suspendMonitor', () => 'monitor');
    stub(src('monitor/monitor.js'), 'resumeMonitor', (projectToReopen) => {
        resumedMonitors.push(projectToReopen);
    });

    await runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));

    check('progress offers a cancel button', progressOptions[0]?.cancellable === true);
    check('cancel in the progress: no "failed" message', state.said.length === 0, state.said.join(' | '));
    check('cancel in the progress: monitor resumed', resumedMonitors.join() === 'monitor');

    removeDir(dir);
};

const cleanupAfterCancel = async () => {
    state.root = createTempDir('sot-root-');

    const leftoverDir = path.join(state.root, 'boards', 'tmp', 'package-123');
    const cli = src('cli/cli.js');
    const compileArgs = [
        'compile',
        'sketch',
    ];
    const installArgs = [
        'core',
        'install',
        'arduino:avr',
    ];
    const runCancelled = (args) => {
        return runAsCommand(() => cli.runWithProgress(args, { title: 'test' }));
    };

    fs.mkdirSync(leftoverDir, { recursive: true });
    stubCancelledProgress();

    await runCancelled(compileArgs);

    check('cancelled compile: the folder of extractions stays untouched', fs.existsSync(leftoverDir));

    await runCancelled(installArgs);
    await waitUntil(() => !fs.existsSync(leftoverDir));

    check('cancelled installation: half-extracted package removed', !fs.existsSync(leftoverDir));

    removeDir(state.root);
};

module.exports = [
    ['cancel is silent', cancelIsSilent],
    ['cancel in the progress is silent', cancelProgressIsSilent],
    ['clean up after a cancelled installation', cleanupAfterCancel],
];
