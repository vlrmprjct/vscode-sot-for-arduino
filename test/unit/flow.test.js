'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { state, stub, check, src } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject, removeDir, runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const secondBuildIsRefused = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM3',
    });
    const runningCompilers = [];
    const cliCalls = [];

    stub(src('cli/cli.js'), 'runWithProgress', (args) => {
        cliCalls.push(args[0]);

        return new Promise((resolve) => {
            runningCompilers.push(resolve);
        });
    });

    const finishCompiler = () => {
        runningCompilers.shift()(true);
    };

    const compile = () => {
        return runAsCommand(() => src('build/build.js').build(openProject(dir)));
    };

    const waitForStart = () => {
        return new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
    };

    const firstBuild = compile();

    await waitForStart();
    await compile();

    const busyMessage = 'ERROR Arduino: arduino-cli is still busy with "Compile". Please wait until it is done.';

    check('second build while the first runs: message, no second compiler', state.said.includes(busyMessage));
    check('only one compiler started', cliCalls.length === 1, cliCalls.join());

    finishCompiler();
    await firstBuild;

    const nextBuild = compile();

    await waitForStart();
    finishCompiler();
    await nextBuild;

    check('after the first build the next one runs', cliCalls.length === 2, cliCalls.join());

    removeDir(dir);
};

const backgroundTasksGiveWay = async () => {
    const cliLock = src('cli/cliLock.js');
    const events = [];
    const catalog = { finish: () => { } };
    const progressTitles = [];

    stub(vscode.window, 'withProgress', (options, task) => {
        progressTitles.push(options.title);
        return task({ report: () => { } });
    });

    const catalogUpdate = cliLock.runInBackground('libraries', () => {
        events.push('catalog started');

        return new Promise((resolve) => {
            catalog.finish = () => {
                events.push('catalog done');
                resolve();
            };
        });
    });

    await Promise.resolve();

    const libraryUpdate = cliLock.runExclusively('Update Adafruit GFX', async () => {
        events.push('update started');
    });

    setTimeout(() => {
        catalog.finish();
    }, 0);
    await Promise.all([
        catalogUpdate,
        libraryUpdate,
    ]);

    check(
        'task of the user waits for the catalog update instead of failing',
        events.join() === 'catalog started,catalog done,update started',
        events.join(),
    );
    check(
        'waiting for the catalog update is shown',
        progressTitles.join() === 'Waiting for the catalog update of libraries …',
        progressTitles.join(),
    );

    const skippedEvents = [];
    const skipCheck = cliLock.runExclusively('Compile', async () => {
        await cliLock.runInBackground('board packages', async () => {
            skippedEvents.push('catalog started');
        });
    });

    await skipCheck;

    check('catalog update is skipped while a task of the user runs', skippedEvents.length === 0, skippedEvents.join());

    const failingTask = cliLock.runExclusively('Broken', () => {
        throw new Error('fails at once');
    });

    await failingTask.catch(() => { });

    const afterFailure = await cliLock.runExclusively('Next', async () => 'runs');

    check('a task that fails at once releases the lock', afterFailure === 'runs');
};

const unansweredNotificationWaits = async () => {
    const notification = vscode.window.showInformationMessage('Install?', 'Install');
    const isAnswered = await Promise.race([
        notification.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 50)),
    ]);
    const modalAnswer = await vscode.window.showInformationMessage('Install?', { modal: true }, 'Install');

    check('test stand-in: a notification without answer stays open, as one the user ignores', !isAnswered);
    check('test stand-in: a modal dialog gets its first button', modalAnswer === 'Install', modalAnswer);
};

const errorsBecomeMessages = async () => {
    await runAsCommand(() => {
        throw new Error('boom');
    });

    check(
        'error: exactly one message with the text',
        state.said.join() === 'ERROR Arduino: boom',
        state.said.join(' | '),
    );
};

// Started from the VS Code debugger, the child process also reports "Debugger attached." on stderr
const splitCharacterStaysWhole = async () => {
    const dir = createTempDir('sot-utf8-');
    const scriptFile = path.join(dir, 'split.js');
    const outputTexts = [];
    const splitScript = [
        'process.stdout.write(Buffer.from([0xC3]));',
        'setTimeout(() => process.stdout.write(Buffer.from([0xA4])), 50);',
    ];
    const cli = src('cli/cli.js');

    fs.writeFileSync(scriptFile, splitScript.join('\n'));
    stub(cli.output, 'append', (text) => outputTexts.push(text));
    await cli.runShellCommand(`"${process.execPath}" "${scriptFile}"`, dir);

    const outputText = outputTexts.join('');
    const isWhole = outputText.includes('ä') && !outputText.includes('�');

    check('ä split between two chunks stays whole', isWhole, outputTexts.join('|'));

    removeDir(dir);
};

const isProcessRunning = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

const waitForProcessEnd = async (pid) => {
    for (let attempt = 0; attempt < 50 && isProcessRunning(pid); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
};

const stopEndsTheWholeTree = async () => {
    const childScript = 'setInterval(() => { }, 1000)';
    const parentScript = [
        "const { spawn } = require('child_process');",
        `const child = spawn(process.execPath, ['-e', '${childScript}'], { stdio: 'ignore' });`,
        'console.log(child.pid);',
        'setInterval(() => { }, 1000);',
    ];
    const parentArgs = [
        '-e',
        parentScript.join('\n'),
    ];
    const parentProcess = childProcess.spawn(process.execPath, parentArgs);
    const pidOutput = await new Promise((resolve) => parentProcess.stdout.once('data', resolve));
    const childPid = Number.parseInt(String(pidOutput), 10);

    src('cli/cli.js').stopProcess(parentProcess);
    await waitForProcessEnd(childPid);

    const isChildRunning = isProcessRunning(childPid);

    check('stop ends arduino-cli together with its tools (Windows)', !isChildRunning, childPid);

    if (isChildRunning) {
        process.kill(childPid);
    }
};

// On Linux and macOS arduino-cli ends its own tools when it is stopped
const WINDOWS_ONLY_TESTS = process.platform === 'win32'
    ? [
        ['stop ends the whole process tree', stopEndsTheWholeTree],
    ]
    : [];

module.exports = [
    ['second build is refused while one runs', secondBuildIsRefused],
    ['background tasks give way', backgroundTasksGiveWay],
    ['unanswered notification waits', unansweredNotificationWaits],
    ['errors become messages', errorsBecomeMessages],
    ['split character stays whole', splitCharacterStaysWhole],
    ...WINDOWS_ONLY_TESTS,
];
