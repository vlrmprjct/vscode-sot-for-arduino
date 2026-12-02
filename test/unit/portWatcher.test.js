'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { state, stub, check, src, createContext, restartExtension } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject, removeDir, runAsCommand } = require('../support/helpers');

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


// The test runner switches the watcher off, a fresh module has the real one
const createWatcherTest = () => {
    restartExtension();
    state.root = createTempDir('sot-root');

    const cli = src('cli/cli.js');
    const spawnedProcesses = [];
    const stoppedProcesses = [];
    const startupTimers = [];

    fs.mkdirSync(path.dirname(cli.getDirs().cli), { recursive: true });
    fs.writeFileSync(cli.getDirs().cli, '');
    stub(global, 'setTimeout', (callback) => startupTimers.push(callback));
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
        endStartup: () => startupTimers.forEach((callback) => callback()),
    };
};

const reportsPluggedPorts = () => {
    const { portWatcher, spawnedProcesses, endStartup } = createWatcherTest();

    portWatcher.watchPorts(true);

    const [watcher] = spawnedProcesses;
    const splitAt = PLUGGED_IN_EVENT.indexOf('"protocol"');

    check('during the startup: nothing reported missing', !portWatcher.isPortMissing('COM7'));

    watcher.stdout.emit('data', PLUGGED_IN_EVENT.slice(0, splitAt));
    watcher.stdout.emit('data', PLUGGED_IN_EVENT.slice(splitAt));
    endStartup();

    const [watchedPort] = portWatcher.getPorts();

    check('plugged in: not missing', !portWatcher.isPortMissing('COM14'));
    check('other port: missing', portWatcher.isPortMissing('COM7'));
    check('no port selected: nothing missing', !portWatcher.isPortMissing(''));
    check('port list for the selection', watchedPort?.port.address === 'COM14', watchedPort);

    watcher.stdout.emit('data', UNPLUGGED_EVENT);

    check('unplugged: missing', portWatcher.isPortMissing('COM14'));

    portWatcher.watchPorts(true);

    check('a second call keeps the one watcher', spawnedProcesses.length === 1, spawnedProcesses.length);
};

const endedWatcherReportsNothing = () => {
    const { portWatcher, spawnedProcesses, endStartup } = createWatcherTest();

    portWatcher.watchPorts(true);
    endStartup();

    const [watcher] = spawnedProcesses;

    watcher.emit('close', 1);

    check('ended watcher: no port reported missing', !portWatcher.isPortMissing('COM7'));
    check('ended watcher: no port list, the selection asks arduino-cli', portWatcher.getPorts() === null);
    check('ended watcher: no restart by itself', spawnedProcesses.length === 1, spawnedProcesses.length);

    portWatcher.watchPorts(true);

    check('ended watcher: next port selection starts it again', spawnedProcesses.length === 2, spawnedProcesses.length);
};

const pausesDuringInstallation = async () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses, endStartup } = createWatcherTest();
    const pausedStates = [];

    portWatcher.watchPorts(true);
    endStartup();

    await portWatcher.runPaused(async () => {
        // A project switch during the installation
        portWatcher.watchPorts(true);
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

const runsOnlyWithProject = () => {
    const { portWatcher, spawnedProcesses, stoppedProcesses } = createWatcherTest();

    portWatcher.watchPorts(false);

    check('no active project: no watcher', spawnedProcesses.length === 0, spawnedProcesses.length);

    portWatcher.watchPorts(true);
    portWatcher.watchPorts(false);

    check('project closed: watcher stopped', stoppedProcesses.length === 1, stoppedProcesses.length);
};

const statusBarMarksMissingPort = () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM3',
    });

    stub(src('board/portWatcher.js'), 'isPortMissing', (port) => port === 'COM3');
    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('views/statusBar.js').createStatusBar(createContext());

    const portItem = state.statusItems.find((item) => item.command === 'arduinoSot.selectPort');

    check('missing port: disconnected icon', portItem?.text === '$(debug-disconnect) COM3', portItem?.text);
    check('missing port: warning color of the theme', portItem?.color?.id === 'arduinoSot.statusBarWarningForeground');
    check('missing port: no background color', !portItem?.backgroundColor);
    check('missing port: tooltip says so', portItem?.tooltip === 'COM3 is not connected', portItem?.tooltip);

    removeDir(dir);
};

const uploadAsksForMissingPort = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM3',
    });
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

    removeDir(dir);
};

const portSelectionUsesWatchedPorts = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM3',
    });
    const { port: watchedPort } = JSON.parse(PLUGGED_IN_EVENT);
    const cliQueries = [];
    const selectedPorts = [];

    stub(src('board/portWatcher.js'), 'getPorts', () => [{ port: watchedPort }]);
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

    removeDir(dir);
};

module.exports = [
    ['watcher reports plugged ports', reportsPluggedPorts],
    ['ended watcher reports nothing', endedWatcherReportsNothing],
    ['watcher pauses during installations', pausesDuringInstallation],
    ['watcher runs only with an active project', runsOnlyWithProject],
    ['status bar marks a missing port', statusBarMarksMissingPort],
    ['upload asks for a missing port', uploadAsksForMissingPort],
    ['port selection uses the watched ports', portSelectionUsesWatchedPorts],
];
