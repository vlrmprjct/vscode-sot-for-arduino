'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { state, stub, check, src, createContext, restartExtension, changeSettings } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject, runAsCommand } = require('../support/helpers');

// Real output of "arduino-cli board list --watch --format json" (1.6.0, Windows 11), Nano clone with CH340
const PLUGGED_IN_EVENT = [
    '{',
    '  "eventType": "add",',
    '  "port": {',
    '    "address": "COM14",',
    '    "label": "COM14",',
    '    "protocol": "serial",',
    '    "protocol_label": "Serial Port (USB)",',
    '    "properties": {',
    '      "pid": "0x7523",',
    '      "serialNumber": "",',
    '      "vid": "0x1A86"',
    '    }',
    '  }',
    '}',
    '',
].join('\n');
const UNPLUGGED_EVENT = [
    '{',
    '  "eventType": "remove",',
    '  "port": {',
    '    "address": "COM14",',
    '    "protocol": "serial",',
    '    "properties": {}',
    '  }',
    '}',
    '',
].join('\n');
// The debug log lines that say the discoveries run, real output as in watchOutput.test.js
const DISCOVERIES_RUNNING_LOG = [
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Starting discovery process","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Received message type: start_sync, message: OK","time":"2026-12-02T08:29:08+01:00"}',
    '',
].join('\r\n');
const REPORT_WAIT_MILLISECONDS = 1000;
const FALLBACK_MILLISECONDS = 90000;


// The test runner switches the watcher off, a fresh module has the real one
// Only the waiting times of the watcher are collected, the quick pick of the VS Code fake answers at once
const createWatcherTest = () => {
    restartExtension();
    state.root = createTempDir('sot-root');

    const cli = src('cli/cli.js');
    const spawnedProcesses = [];
    const stoppedProcesses = [];
    const timers = [];

    fs.mkdirSync(path.dirname(cli.getDirs().cli), { recursive: true });
    fs.writeFileSync(cli.getDirs().cli, '');
    const { setTimeout: runLater } = global;

    stub(global, 'setTimeout', (callback, milliseconds) => {
        const isAnswerOfQuickPick = milliseconds === 0;

        if (isAnswerOfQuickPick) {
            return runLater(callback, 0);
        }

        timers.push({ callback, milliseconds });
    });
    stub(cli, 'stopProcess', (stoppedProcess) => stoppedProcesses.push(stoppedProcess));
    stub(cli, 'spawnCli', () => {
        const fakeProcess = new EventEmitter();

        fakeProcess.stdout = new EventEmitter();
        spawnedProcesses.push(fakeProcess);
        return fakeProcess;
    });

    return {
        portWatcher: src('board/portWatcher.js'),
        spawnedProcesses,
        stoppedProcesses,
        letTimePass: (passedMilliseconds) => {
            const dueTimers = timers.filter((timer) => timer.milliseconds <= passedMilliseconds);

            dueTimers.forEach((timer) => timer.callback());
        },
    };
};

const reportsPluggedPorts = () => {
    const { portWatcher, spawnedProcesses } = createWatcherTest();

    portWatcher.setProjectActive(true);

    const [watcher] = spawnedProcesses;
    const splitAt = PLUGGED_IN_EVENT.indexOf('"protocol"');

    check('during the startup: nothing reported missing', !portWatcher.isPortMissing('COM7'));

    watcher.stdout.emit('data', PLUGGED_IN_EVENT.slice(0, splitAt));

    check('half a report: still nothing reported missing', !portWatcher.isPortMissing('COM7'));

    watcher.stdout.emit('data', PLUGGED_IN_EVENT.slice(splitAt));

    const [watchedPort] = portWatcher.getPorts();

    check('plugged in: not missing', !portWatcher.isPortMissing('COM14'));
    check('other port: missing', portWatcher.isPortMissing('COM7'));
    check('no port selected: nothing missing', !portWatcher.isPortMissing(''));
    check('port list for the selection', watchedPort?.port.address === 'COM14', watchedPort);

    watcher.stdout.emit('data', UNPLUGGED_EVENT);

    check('unplugged: missing', portWatcher.isPortMissing('COM14'));

    portWatcher.setProjectActive(true);

    check('a second call keeps the one watcher', spawnedProcesses.length === 1, spawnedProcesses.length);
};

const endedWatcherReportsNothing = () => {
    const { portWatcher, spawnedProcesses, letTimePass } = createWatcherTest();

    portWatcher.setProjectActive(true);
    letTimePass(FALLBACK_MILLISECONDS);

    const [watcher] = spawnedProcesses;

    check('no port connected: after the waiting time a saved port is missing', portWatcher.isPortMissing('COM7'));

    watcher.emit('close', 1);

    check('ended watcher: no port reported missing', !portWatcher.isPortMissing('COM7'));
    check('ended watcher: no port list, the selection asks arduino-cli', portWatcher.getPorts() === null);
    check('ended watcher: no restart by itself', spawnedProcesses.length === 1, spawnedProcesses.length);

    portWatcher.setProjectActive(true);

    check('ended watcher: next port selection starts it again', spawnedProcesses.length === 2, spawnedProcesses.length);
};

const pausesDuringInstallation = async () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses, letTimePass } = createWatcherTest();
    const pausedStates = [];

    portWatcher.setProjectActive(true);
    letTimePass(FALLBACK_MILLISECONDS);

    await portWatcher.runPaused(async () => {
        // A project switch during the installation
        portWatcher.setProjectActive(true);
        pausedStates.push({
            spawnedCount: spawnedProcesses.length,
            stoppedCount: stoppedProcesses.length,
            isPortMissing: portWatcher.isPortMissing('COM7'),
        });
    });

    const [pausedState] = pausedStates;

    check('installation: watcher stopped before', pausedState?.stoppedCount === 1, pausedState);
    check('installation: a project switch does not start it meanwhile', pausedState?.spawnedCount === 1, pausedState);
    check('installation: no port reported missing meanwhile', pausedState?.isPortMissing === false);
    check('installation done: watcher runs again', spawnedProcesses.length === 2, spawnedProcesses.length);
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

    const expectedStates = [true, false, true, true];

    check(
        'watcher follows the project: start, sketch without project, back, other file keeps the project',
        projectStates.join() === expectedStates.join(),
        projectStates.join(),
    );
};

const followsSotFolderAndExtension = () => {
    const projectDir = createProjectDir({ board: 'arduino:avr:nano' });
    const portWatcher = src('board/portWatcher.js');
    const context = createContext();
    const watcherCalls = [];

    stub(portWatcher, 'stop', () => watcherCalls.push('stop'));
    stub(portWatcher, 'setProjectActive', (isProjectActive) => watcherCalls.push(`active ${isProjectActive}`));
    openProject(projectDir);
    src('extension.js').activate(context);
    watcherCalls.length = 0;

    changeSettings({ root: createTempDir('other-sot-') });

    check(
        'new SoT folder: old watcher stopped, new one started',
        watcherCalls.join() === 'stop,active true',
        watcherCalls.join(),
    );

    watcherCalls.length = 0;
    context.subscriptions.forEach((subscription) => subscription.dispose?.());

    check('extension ends: watcher stopped', watcherCalls.includes('stop'), watcherCalls.join());
};

const readyWithoutPortsOnceDiscoveriesRun = async () => {
    const { portWatcher, spawnedProcesses, letTimePass } = createWatcherTest();

    portWatcher.setProjectActive(true);

    const [watcher] = spawnedProcesses;
    const loadedPortLists = [];
    const portLoad = portWatcher.loadPorts().then((ports) => loadedPortLists.push(ports));

    watcher.stdout.emit('data', DISCOVERIES_RUNNING_LOG);

    check('discoveries run: no mark yet, reports may still come', !portWatcher.isPortMissing('COM7'));

    letTimePass(REPORT_WAIT_MILLISECONDS);
    await portLoad;

    const [loadedPorts] = loadedPortLists;

    check('no port connected: a second later the saved port is missing', portWatcher.isPortMissing('COM7'));
    check('port selection waited for the watcher: empty list', loadedPorts?.length === 0, loadedPorts);
};

const QUERY_DELAY_LIMIT_MILLISECONDS = 15000;

const letPromisesRun = () => {
    return new Promise((resolve) => setImmediate(resolve));
};

const queriesWaitForFirstReport = async () => {
    const { portWatcher, spawnedProcesses } = createWatcherTest();
    const cli = src('cli/cli.js');
    const moments = [];

    portWatcher.setProjectActive(true);

    const queriesDone = cli.waitForQueries().then(() => moments.push('queries continue'));
    const [watcher] = spawnedProcesses;

    await letPromisesRun();

    check('watcher starting: queries wait', moments.length === 0, moments.join());

    watcher.stdout.emit('data', PLUGGED_IN_EVENT);
    await queriesDone;

    check('port reported: queries continue', moments.length === 1, moments.join());
};

const queriesWaitAtMostTheLimit = async () => {
    const { portWatcher, letTimePass } = createWatcherTest();
    const cli = src('cli/cli.js');
    const moments = [];

    portWatcher.setProjectActive(true);

    const queriesDone = cli.waitForQueries().then(() => moments.push('queries continue'));

    letTimePass(QUERY_DELAY_LIMIT_MILLISECONDS - 1);
    await letPromisesRun();

    check('no report yet: queries still wait', moments.length === 0, moments.join());

    letTimePass(QUERY_DELAY_LIMIT_MILLISECONDS);
    await queriesDone;

    check('no report after 15 s: queries continue anyway', moments.length === 1, moments.join());
};

const runsOnlyWithProject = () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses } = createWatcherTest();

    portWatcher.setProjectActive(false);

    check('no active project: no watcher', spawnedProcesses.length === 0, spawnedProcesses.length);

    portWatcher.setProjectActive(true);
    portWatcher.setProjectActive(false);

    check('project closed: watcher stopped', stoppedProcesses.length === 1, stoppedProcesses.length);
};

const uploadAsksForMissingPort = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano', port: 'COM3' });
    const uploadCalls = [];

    stub(src('board/portWatcher.js'), 'isPortMissing', (port) => port === 'COM3');
    stub(src('board/portSelection.js'), 'selectPort', async () => 'COM14');
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        uploadCalls.push(args.join(' '));
        return true;
    });

    await runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));

    const [uploadCall] = uploadCalls;

    check(
        'missing port before the upload: port selection, then upload there',
        uploadCall?.includes('-p COM14'),
        uploadCall,
    );
};

const portSelectionUsesWatchedPorts = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano', port: 'COM3' });
    const { portWatcher, spawnedProcesses } = createWatcherTest();
    const cliQueries = [];
    const selectedPorts = [];

    portWatcher.setProjectActive(true);
    spawnedProcesses[0].stdout.emit('data', PLUGGED_IN_EVENT);
    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliQueries.push(args.join(' '));
        return {};
    });
    state.answers.push('COM14');

    await runAsCommand(async () => {
        selectedPorts.push(await src('board/portSelection.js').selectPort(openProject(dir)));
    });

    const [selectedPort] = selectedPorts;

    check('port selection: watched port offered', selectedPort === 'COM14', selectedPort);
    check('port selection: no extra board list', cliQueries.length === 0, cliQueries);
};

module.exports = [
    ['watcher reports plugged ports', reportsPluggedPorts],
    ['ended watcher reports nothing', endedWatcherReportsNothing],
    ['watcher pauses during installations', pausesDuringInstallation],
    ['watcher runs only with an active project', runsOnlyWithProject],
    ['watcher ready without ports once the discoveries run', readyWithoutPortsOnceDiscoveriesRun],
    ['queries during the watcher start', queriesWaitForFirstReport],
    ['queries during a slow watcher start', queriesWaitAtMostTheLimit],
    ['watcher follows the active project', followsActiveProject],
    ['watcher follows the SoT folder and the extension', followsSotFolderAndExtension],
    ['upload asks for a missing port', uploadAsksForMissingPort],
    ['port selection uses the watched ports', portSelectionUsesWatchedPorts],
];
