'use strict';

const { EventEmitter } = require('events');
const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir } = require('../support/helpers');
const { createFakeProcess, createMonitorTest } = require('../support/monitorFakes');
const { vscode } = require('../support/vscodeMock');


const uploadWaitsForMonitorEnd = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const monitor = src('monitor/monitor.js');
    const processEvents = new EventEmitter();
    const endingProcess = {
        ...createFakeProcess(),
        on: (event, listener) => processEvents.on(event, listener),
        kill: () => {
            setTimeout(() => processEvents.emit('close', null), 100);
        },
    };

    stub(src('cli/cli.js'), 'spawnCli', () => endingProcess);
    monitor.initMonitor(createContext().workspaceState);
    await monitor.toggleMonitor(openProject(dir));

    const startTime = Date.now();
    const projectToReopen = await monitor.suspendMonitor();
    const waitedMilliseconds = Date.now() - startTime;

    check(
        'upload while on: waits until the monitor process has ended and the port is free',
        waitedMilliseconds >= 90 && projectToReopen?.dir === dir,
        `${waitedMilliseconds} ms`,
    );

    monitor.closeMonitor();
    removeDir(dir);
};

const stopBeforeTerminalOpens = async () => {
    const { dir, monitor, project, spawnedProcesses } = createMonitorTest();
    const terminals = [];

    stub(vscode.window, 'createTerminal', (options) => {
        const terminal = {
            pty: options.pty,
            show: () => { },
            dispose: () => { },
        };

        terminals.push(terminal);
        return terminal;
    });

    await monitor.toggleMonitor(project);

    const projectToReopen = await monitor.suspendMonitor();

    terminals[0].pty.open();

    check(
        'stopped before the terminal opened: no monitor process, the port stays free for the upload',
        spawnedProcesses.length === 0 && projectToReopen?.dir === dir,
    );

    removeDir(dir);
};

const manualStartBeforeReopen = async () => {
    const { dir, monitor, project, spawnedProcesses } = createMonitorTest();
    const timers = [];

    stub(global, 'setTimeout', (callback) => {
        timers.push(callback);
        return { unref: () => { } };
    });

    await monitor.toggleMonitor(project);
    monitor.resumeMonitor(await monitor.suspendMonitor());
    await monitor.toggleMonitor(project);
    timers.forEach((callback) => callback());

    check(
        'switched on by hand before the reopen: only one more monitor process',
        spawnedProcesses.length === 2,
        spawnedProcesses.length,
    );

    monitor.closeMonitor();
    removeDir(dir);
};

const stubSlowlyEndingProcesses = (events) => {
    stub(src('cli/cli.js'), 'spawnCli', () => {
        const processEvents = new EventEmitter();

        events.push('start');

        return {
            ...createFakeProcess(),
            on: (event, listener) => processEvents.on(event, listener),
            kill: () => {
                setTimeout(() => {
                    events.push('end');
                    processEvents.emit('close', null);
                }, 50);
            },
        };
    });
};

const quickOffAndOn = async () => {
    const { dir, monitor, project } = createMonitorTest();
    const events = [];

    stubSlowlyEndingProcesses(events);
    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);

    check('off and on at once: the new process starts after the old one has ended', events.join() === 'start,end,start', events.join());

    monitor.closeMonitor();
    removeDir(dir);
};

const uploadOrSecondClickWhileWaiting = async () => {
    const { dir, monitor, project } = createMonitorTest();
    const events = [];

    stubSlowlyEndingProcesses(events);
    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);
    await Promise.all([
        monitor.toggleMonitor(project),
        monitor.toggleMonitor(project),
    ]);

    check('second click while waiting: only one new monitor', events.join() === 'start,end,start', events.join());

    events.length = 0;
    await monitor.toggleMonitor(project);

    const waitingStart = monitor.toggleMonitor(project).catch((error) => error);
    const projectToReopen = await monitor.suspendMonitor();
    const startError = await waitingStart;

    check(
        'upload starts while waiting: the monitor stays off',
        startError instanceof Error && !events.includes('start'),
        `${events.join()} ${startError?.message}`,
    );

    monitor.resumeMonitor(projectToReopen);
    monitor.closeMonitor();
    removeDir(dir);
};

const closedDuringUpload = async () => {
    const { dir, monitor, project, spawnedProcesses } = createMonitorTest();
    const timers = [];

    stub(global, 'setTimeout', (callback) => {
        timers.push(callback);
        return { unref: () => { } };
    });

    await monitor.toggleMonitor(project);

    const projectToReopen = await monitor.suspendMonitor();

    monitor.forgetClosedTerminal(state.terminals[0]);
    monitor.resumeMonitor(projectToReopen);
    timers.forEach((callback) => callback());

    check('terminal closed during the upload: it stays closed afterwards', spawnedProcesses.length === 1, spawnedProcesses.length);

    removeDir(dir);
};

const restartWhileUploadStarts = async () => {
    const { dir, monitor, project } = createMonitorTest();
    const events = [];

    stubSlowlyEndingProcesses(events);
    await monitor.toggleMonitor(project);

    const restart = monitor.restartMonitor();
    const projectToReopen = await monitor.suspendMonitor();

    await restart;

    check('restart while an upload starts: the monitor stays off', events.join() === 'start,end', events.join());

    monitor.resumeMonitor(projectToReopen);
    monitor.closeMonitor();
    removeDir(dir);
};

module.exports = [
    ['restart while an upload starts', restartWhileUploadStarts],
    ['upload waits for the monitor to end', uploadWaitsForMonitorEnd],
    ['monitor stopped before its terminal opens', stopBeforeTerminalOpens],
    ['monitor switched on before the reopen after an upload', manualStartBeforeReopen],
    ['monitor off and on at once', quickOffAndOn],
    ['upload or second click while the monitor waits', uploadOrSecondClickWhileWaiting],
    ['monitor closed during an upload', closedDuringUpload],
];
