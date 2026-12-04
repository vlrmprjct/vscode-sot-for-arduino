'use strict';

const { stub, check, src } = require('../support/toolkit');
const { createProjectDir, openProject, runAsCommand } = require('../support/helpers');


const secondBuildIsRefused = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno', port: 'COM3' });
    const runningCompilers = [];
    const cliCalls = [];

    const finishCompiler = () => runningCompilers.shift()(true);
    const compile = () => runAsCommand(() => src('build/build.js').build(openProject(dir)));
    const waitForStart = () => new Promise((resolve) => setTimeout(resolve, 0));

    stub(src('cli/cli.js'), 'runWithProgress', (args) => {
        cliCalls.push(args[0]);
        return new Promise((resolve) => runningCompilers.push(resolve));
    });

    const firstBuild = compile();

    await waitForStart();
    await compile();

    check('second build while the first runs: no second compiler', cliCalls.length === 1, cliCalls.join());

    finishCompiler();
    await firstBuild;

    const nextBuild = compile();

    await waitForStart();
    finishCompiler();
    await nextBuild;

    check('after the first build the next one runs', cliCalls.length === 2, cliCalls.join());
};

const backgroundTasksGiveWay = async () => {
    const cliLock = src('cli/cliLock.js');
    const events = [];
    const catalog = { finish: () => { } };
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
    await Promise.all([catalogUpdate, libraryUpdate]);

    check(
        'task of the user waits for the catalog update instead of failing',
        events.join() === 'catalog started,catalog done,update started',
        events.join(),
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
