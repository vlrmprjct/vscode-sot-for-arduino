'use strict';

const { state, stub, check } = require('../support/toolkit');
const { createFakeProcess, createMonitorTest, holdTimers } = require('../support/monitorFakes');
const { openProject } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


// The monitor process ends 50 ms after kill(), events: start, end
const createSlowMonitorTest = () => {
    const events = [];

    return { events, ...createMonitorTest(() => createFakeProcess({ endDelay: 50, events })) };
};

const uploadWaitsForMonitorEnd = async () => {
    const { dir, monitor, project } = createSlowMonitorTest();

    await monitor.toggleMonitor(project);

    const startTime = Date.now();
    const projectToReopen = await monitor.suspendMonitor();
    const waitedMilliseconds = Date.now() - startTime;

    check(
        'upload while on: waits until the monitor process has ended and the port is free',
        waitedMilliseconds >= 40 && projectToReopen?.dir === dir,
        `${waitedMilliseconds} ms`,
    );
    monitor.closeMonitor();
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
};

const manualStartBeforeReopen = async () => {
    const { monitor, project, spawnedProcesses } = createMonitorTest();
    const runTimers = holdTimers();

    await monitor.toggleMonitor(project);
    monitor.resumeMonitor(await monitor.suspendMonitor());
    await monitor.toggleMonitor(project);
    runTimers();

    check('switched on by hand before the reopen: one more', spawnedProcesses.length === 2, spawnedProcesses.length);
    monitor.closeMonitor();
};

const quickOffAndOn = async () => {
    const { events, monitor, project } = createSlowMonitorTest();

    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);

    check('off and on at once: new process after the old one ended', events.join() === 'start,end,start', events);
    monitor.closeMonitor();
};

const uploadOrSecondClickWhileWaiting = async () => {
    const { events, monitor, project } = createSlowMonitorTest();

    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);
    await Promise.all([monitor.toggleMonitor(project), monitor.toggleMonitor(project)]);

    check('second click while waiting: only one new monitor', events.join() === 'start,end,start', events);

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
};

const closedDuringUpload = async () => {
    const { monitor, project, spawnedProcesses } = createMonitorTest();
    const runTimers = holdTimers();

    await monitor.toggleMonitor(project);

    const projectToReopen = await monitor.suspendMonitor();

    monitor.forgetClosedTerminal(state.terminals[0]);
    monitor.resumeMonitor(projectToReopen);
    runTimers();

    check('terminal closed during the upload: stays closed', spawnedProcesses.length === 1, spawnedProcesses.length);
};

const restartWhileUploadStarts = async () => {
    const { events, monitor, project } = createSlowMonitorTest();

    await monitor.toggleMonitor(project);

    const restart = monitor.restartMonitor();
    const projectToReopen = await monitor.suspendMonitor();

    await restart;

    check('restart while an upload starts: the monitor stays off', events.join() === 'start,end', events);

    const runTimers = holdTimers();

    monitor.resumeMonitor(projectToReopen);
    runTimers();

    check(
        'restart while an upload starts: the monitor is back after the upload',
        events.join() === 'start,end,start',
        events,
    );
    monitor.closeMonitor();
};

// The port can be chosen anew in the port selection of the upload, the monitor follows it
const reopenWithPortChosenDuringUpload = async () => {
    const { dir, monitor, project, spawnedArgs } = createMonitorTest();
    const runTimers = holdTimers();

    await monitor.toggleMonitor(project);

    const projectToReopen = await monitor.suspendMonitor();

    openProject(dir).update({ port: 'COM9' });
    monitor.resumeMonitor(projectToReopen);
    runTimers();

    const reopenArgs = spawnedArgs.at(-1);

    check(
        'port changed during the upload: monitor reopens on the new port',
        reopenArgs.includes('-p COM9'),
        reopenArgs,
    );
    monitor.closeMonitor();
};

module.exports = [
    ['restart while an upload starts', restartWhileUploadStarts],
    ['monitor reopens on a port chosen during the upload', reopenWithPortChosenDuringUpload],
    ['upload waits for the monitor to end', uploadWaitsForMonitorEnd],
    ['monitor stopped before its terminal opens', stopBeforeTerminalOpens],
    ['monitor switched on before the reopen after an upload', manualStartBeforeReopen],
    ['monitor off and on at once', quickOffAndOn],
    ['upload or second click while the monitor waits', uploadOrSecondClickWhileWaiting],
    ['monitor closed during an upload', closedDuringUpload],
];
