'use strict';

const { state, stub, check, src } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir, runAsCommand } = require('../support/helpers');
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

module.exports = [
    ['second build is refused while one runs', secondBuildIsRefused],
    ['background tasks give way', backgroundTasksGiveWay],
];
