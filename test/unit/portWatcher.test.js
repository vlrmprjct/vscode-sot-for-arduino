'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { state, stub, check, src, createContext, restartExtension, changeSettings } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject, runAsCommand } = require('../support/helpers');

// Shape and indentation of "arduino-cli board list --watch --format json" (1.6.0, Windows 11), Nano clone with CH340
const formatEvent = (event) => `${JSON.stringify(event, null, 2)}\n`;
const PLUGGED_IN_EVENT = formatEvent({
    eventType: 'add',
    port: {
        address: 'COM14',
        label: 'COM14',
        protocol: 'serial',
        protocol_label: 'Serial Port (USB)',
        properties: { pid: '0x7523', serialNumber: '', vid: '0x1A86' },
    },
});
const UNPLUGGED_EVENT = formatEvent({
    eventType: 'remove',
    port: { address: 'COM14', protocol: 'serial', properties: {} },
});
// The debug log lines that say the discoveries run, real output as in watchOutput.test.js
const DISCOVERIES_RUNNING_LOG = [
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Starting discovery process","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Received message type: start_sync, message: OK","time":"2026-12-02T08:29:08+01:00"}',
    '',
].join('\r\n');
const REPORT_WAIT_MILLISECONDS = 1000;
const QUERY_DELAY_LIMIT_MILLISECONDS = 15000;
const FALLBACK_MILLISECONDS = 90000;


const letPromisesRun = () => new Promise((resolve) => setImmediate(resolve));

// The test runner switches the watcher off, a fresh module has the real one.
// Only the waiting times of the watcher are collected, the quick pick of the VS Code fake answers at once (0 ms).
const createWatcherTest = () => {
    restartExtension();
    state.root = createTempDir('sot-root');

    const cli = src('cli/cli.js');
    const spawnedProcesses = [];
    const stoppedProcesses = [];
    const timers = [];
    const { setTimeout: runLater } = global;

    fs.mkdirSync(path.dirname(cli.getDirs().cli), { recursive: true });
    fs.writeFileSync(cli.getDirs().cli, '');
    stub(global, 'setTimeout', (callback, milliseconds) => {
        return milliseconds === 0 ? runLater(callback, 0) : timers.push({ callback, milliseconds });
    });
    stub(cli, 'stopProcess', (stoppedProcess) => {
        stoppedProcesses.push(stoppedProcess);
        runLater(() => stoppedProcess.emit('close', null), 0);
    });
    stub(cli, 'spawnCli', () => {
        const fakeProcess = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            stderr: new EventEmitter(),
        });

        spawnedProcesses.push(fakeProcess);
        return fakeProcess;
    });

    const portWatcher = src('board/portWatcher.js');

    portWatcher.setProjectActive(true);

    return {
        cli,
        portWatcher,
        spawnedProcesses,
        stoppedProcesses,
        report: (text) => spawnedProcesses[0].stdout.emit('data', text),
        // A timer fires once, like a real one
        letTimePass: (passed) => {
            const dueTimers = timers.filter((timer) => timer.milliseconds <= passed);

            timers.splice(0, Infinity, ...timers.filter((timer) => !dueTimers.includes(timer)));
            dueTimers.forEach((timer) => timer.callback());
        },
    };
};

const reportsPluggedPorts = () => {
    const { portWatcher, spawnedProcesses, report } = createWatcherTest();
    const splitAt = PLUGGED_IN_EVENT.indexOf('"protocol"');

    check('during the startup: nothing reported missing', !portWatcher.isPortMissing('COM7'));
    report(PLUGGED_IN_EVENT.slice(0, splitAt));
    check('half a report: still nothing reported missing', !portWatcher.isPortMissing('COM7'));
    report(PLUGGED_IN_EVENT.slice(splitAt));

    const [watchedPort] = portWatcher.getPorts();

    check('plugged in: not missing', !portWatcher.isPortMissing('COM14'));
    check('other port: missing', portWatcher.isPortMissing('COM7'));
    check('no port selected: nothing missing', !portWatcher.isPortMissing(''));
    check('port list for the selection', watchedPort?.port.address === 'COM14', watchedPort);
    report(UNPLUGGED_EVENT);
    check('unplugged: missing', portWatcher.isPortMissing('COM14'));
    portWatcher.setProjectActive(true);
    check('a second call keeps the one watcher', spawnedProcesses.length === 1, spawnedProcesses.length);
};

const endedWatcherReportsNothing = () => {
    const { portWatcher, spawnedProcesses, letTimePass } = createWatcherTest();

    letTimePass(FALLBACK_MILLISECONDS);
    check('no port connected: after the waiting time a saved port is missing', portWatcher.isPortMissing('COM7'));
    spawnedProcesses[0].emit('close', 1);
    check('ended watcher: no port reported missing', !portWatcher.isPortMissing('COM7'));
    check('ended watcher: no port list, the selection asks arduino-cli', portWatcher.getPorts() === null);
    check('ended watcher: no restart by itself', spawnedProcesses.length === 1, spawnedProcesses.length);
    portWatcher.setProjectActive(true);
    check('ended watcher: next port selection starts it again', spawnedProcesses.length === 2, spawnedProcesses.length);
};

const pausesDuringInstallation = async () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses, letTimePass } = createWatcherTest();
    const paused = {};

    letTimePass(FALLBACK_MILLISECONDS);
    await portWatcher.runPaused(async () => {
        // A project switch during the installation
        portWatcher.setProjectActive(true);
        Object.assign(paused, {
            spawned: spawnedProcesses.length,
            stopped: stoppedProcesses.length,
            isMissing: portWatcher.isPortMissing('COM7'),
        });
    });

    check('installation: watcher stopped before', paused.stopped === 1, paused);
    check('installation: a project switch does not start it meanwhile', paused.spawned === 1, paused);
    check('installation: no port reported missing meanwhile', paused.isMissing === false);
    check('installation done: watcher runs again', spawnedProcesses.length === 2, spawnedProcesses.length);
};

// An arduino-cli update replaces the file the watcher runs from, Windows refuses that until it has ended
const installationWaitsForWatcherEnd = async () => {
    const { cli, portWatcher, spawnedProcesses } = createWatcherTest();
    const events = [];

    stub(cli, 'stopProcess', () => events.push('stop requested'));

    const installation = portWatcher.runPaused(async () => {
        events.push('installation');
    });

    await Promise.resolve();
    events.push('watcher ended');
    spawnedProcesses[0].emit('close', null);
    await installation;

    const order = events.join(', ');
    const isAfterWatcherEnd = order === 'stop requested, watcher ended, installation';

    check('installation starts after the watcher has ended', isAfterWatcherEnd, order);
};

const runsOnlyWithProject = () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses } = createWatcherTest();

    portWatcher.setProjectActive(false);
    check('project closed: watcher stopped', stoppedProcesses.length === 1, stoppedProcesses.length);
    portWatcher.setProjectActive(false);
    check('no active project: no new watcher', spawnedProcesses.length === 1, spawnedProcesses.length);
};

const readyWithoutPortsOnceDiscoveriesRun = async () => {
    const { portWatcher, report, letTimePass } = createWatcherTest();
    const portLoad = portWatcher.loadPorts();

    report(DISCOVERIES_RUNNING_LOG);
    check('discoveries run: no mark yet, reports may still come', !portWatcher.isPortMissing('COM7'));
    letTimePass(REPORT_WAIT_MILLISECONDS);

    const loadedPorts = await portLoad;

    check('no port connected: a second later the saved port is missing', portWatcher.isPortMissing('COM7'));
    check('port selection waited for the watcher: empty list', loadedPorts?.length === 0, loadedPorts);
};

const isDone = (promise) => Promise.race([promise.then(() => true), letPromisesRun().then(() => false)]);

const queriesWaitForFirstReport = async () => {
    const { cli, portWatcher, spawnedProcesses, report } = createWatcherTest();
    const queries = cli.waitForQueries();

    check('watcher starting: queries wait', !(await isDone(queries)));
    report(PLUGGED_IN_EVENT);
    check('port reported: queries continue', await isDone(queries));

    await portWatcher.runPaused(async () => { });

    check('installation done: watcher runs again', spawnedProcesses.length === 2, spawnedProcesses.length);
    check('installation done: queries do not wait for the port again', await isDone(cli.waitForQueries()));
};

const queriesWaitAtMostTheLimit = async () => {
    const { cli, letTimePass } = createWatcherTest();
    const queries = cli.waitForQueries();

    letTimePass(QUERY_DELAY_LIMIT_MILLISECONDS - 1);
    check('no report yet: queries still wait', !(await isDone(queries)));
    letTimePass(QUERY_DELAY_LIMIT_MILLISECONDS);
    check('no report after 15 s: queries continue anyway', await isDone(queries));
};

const followsActiveProject = () => {
    const projectDir = createProjectDir({ board: 'arduino:avr:nano' });
    const sketchDir = createTempDir('sketch-');
    const projectStates = [];
    const switchEditorTo = (file) => {
        state.activeFile = file;
        state.editorListeners.forEach((listener) => listener());
    };

    stub(src('board/portWatcher.js'), 'setProjectActive', (isProjectActive) => projectStates.push(isProjectActive));
    fs.writeFileSync(path.join(sketchDir, 'blink.ino'), '');
    openProject(projectDir);
    src('views/projectChanges.js').watchForChanges(createContext());
    switchEditorTo(path.join(sketchDir, 'blink.ino'));
    switchEditorTo(path.join(projectDir, 'code', 'code.ino'));
    switchEditorTo(path.join(sketchDir, 'notes.txt'));

    // Start, sketch without project, back, other file keeps the project
    check('watcher follows the project', projectStates.join() === 'true,false,true,true', projectStates.join());
};

const followsSotFolderAndExtension = () => {
    const portWatcher = src('board/portWatcher.js');
    const context = createContext();
    const watcherCalls = [];

    stub(portWatcher, 'stop', () => watcherCalls.push('stop'));
    stub(portWatcher, 'setProjectActive', (isProjectActive) => watcherCalls.push(`active ${isProjectActive}`));
    openProject(createProjectDir({ board: 'arduino:avr:nano' }));
    src('extension.js').activate(context);
    watcherCalls.length = 0;
    changeSettings({ root: createTempDir('other-sot-') });
    check('new SoT folder: old watcher stopped, new started', watcherCalls.join() === 'stop,active true', watcherCalls);
    watcherCalls.length = 0;
    context.subscriptions.forEach((subscription) => subscription.dispose?.());
    check('extension ends: watcher stopped', watcherCalls.includes('stop'), watcherCalls.join());
};

const uploadAsksForMissingPort = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano', port: 'COM3' });
    const uploadCalls = [];

    stub(src('board/portWatcher.js'), 'getPorts', () => []);
    stub(src('board/portSelection.js'), 'selectPort', async () => 'COM14');
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => uploadCalls.push(args.join(' ')));
    await runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));
    check('missing port before the upload: selection, then upload', uploadCalls[0]?.includes('-p COM14'), uploadCalls);
};

// Right after the start the watcher does not know the ports yet, a saved port that is not connected
// must not be uploaded to: the upload waits for the ports
const uploadRightAfterTheStart = async () => {
    const { report } = createWatcherTest();
    const uploadCalls = [];
    const selections = [];
    const upload = (port) => {
        const dir = createProjectDir({ board: 'arduino:avr:nano', port });

        return runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));
    };

    stub(src('board/portSelection.js'), 'selectPort', async () => {
        selections.push('asked');
        return 'COM14';
    });
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => uploadCalls.push(args.join(' ')));
    // The upload method of the board saved from the last session: no arduino-cli query that would wait for the ports
    stub(src('board/uploadMethod.js'), 'needsProgrammerForUpload', async () => false);

    const uploadToMissingPort = upload('COM7');

    await new Promise((resolve) => setImmediate(resolve));

    check('watcher still starting: no upload yet', uploadCalls.length === 0, uploadCalls);

    report(PLUGGED_IN_EVENT);
    await uploadToMissingPort;

    check('saved port not connected: port asked', selections.length === 1, selections);
    check('then uploaded to the chosen port', uploadCalls.at(-1)?.includes('-p COM14'), uploadCalls);

    await upload('COM14');

    check('saved port connected: no question', selections.length === 1, selections);
    check('uploaded to the saved port', uploadCalls.at(-1)?.includes('-p COM14'), uploadCalls);
};

const portSelectionUsesWatchedPorts = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano', port: 'COM3' });
    const { cli, report } = createWatcherTest();
    const cliQueries = [];
    let selectedPort;

    report(PLUGGED_IN_EVENT);
    stub(cli, 'runJson', async (args) => cliQueries.push(args.join(' ')));
    state.answers.push('COM14');
    await runAsCommand(async () => {
        selectedPort = await src('board/portSelection.js').selectPort(openProject(dir));
    });
    check('port selection: watched port offered', selectedPort === 'COM14', selectedPort);
    check('port selection: no extra board list', cliQueries.length === 0, cliQueries);
};

// Unread error output fills the pipe until arduino-cli blocks and reports no more ports
const errorOutputIsRead = () => {
    const { spawnedProcesses } = createWatcherTest();

    spawnedProcesses[0].stderr.emit('data', 'serial-discovery: port busy\n');

    const warning = state.logWarnings.at(-1) ?? '';

    check('error output of the watcher in the log', warning.includes('serial-discovery: port busy'), warning);
};

module.exports = [
    ['watcher reports plugged ports', reportsPluggedPorts],
    ['watcher reads its error output', errorOutputIsRead],
    ['ended watcher reports nothing', endedWatcherReportsNothing],
    ['watcher pauses during installations', pausesDuringInstallation],
    ['installation waits for the watcher to end', installationWaitsForWatcherEnd],
    ['watcher runs only with an active project', runsOnlyWithProject],
    ['watcher ready without ports once the discoveries run', readyWithoutPortsOnceDiscoveriesRun],
    ['queries during the watcher start', queriesWaitForFirstReport],
    ['queries during a slow watcher start', queriesWaitAtMostTheLimit],
    ['watcher follows the active project', followsActiveProject],
    ['watcher follows the SoT folder and the extension', followsSotFolderAndExtension],
    ['upload asks for a missing port', uploadAsksForMissingPort],
    ['upload right after the start waits for the ports', uploadRightAfterTheStart],
    ['port selection uses the watched ports', portSelectionUsesWatchedPorts],
];
