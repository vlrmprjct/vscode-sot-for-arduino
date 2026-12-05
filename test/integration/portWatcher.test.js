'use strict';

const fs = require('fs');
const path = require('path');
const util = require('util');
const childProcess = require('child_process');
const { state, check, src, restartExtension, findSotFolder } = require('../support/toolkit');
const { createSkippedTests } = require('../support/helpers');

const SOT_FOLDER = findSotFolder();
const POLL_MILLISECONDS = 200;
const MAX_WAIT_MILLISECONDS = 30000;
const DISCOVERY_NAME = /-discovery\.exe$/;

const execFile = util.promisify(childProcess.execFile);


const isCliAvailable = () => {
    return Boolean(SOT_FOLDER) && fs.existsSync(path.join(SOT_FOLDER, 'cli'));
};

const waitFor = async (isDone) => {
    const startTime = Date.now();

    while (!(await isDone()) && Date.now() - startTime < MAX_WAIT_MILLISECONDS) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MILLISECONDS));
    }
};

const loadProcesses = async (filter) => {
    const query = `Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`;
    const powershellArgs = [
        '-NoProfile',
        '-Command',
        query,
    ];
    const { stdout } = await execFile('powershell', powershellArgs, { windowsHide: true });
    const lines = stdout.split(/\r?\n/).filter(Boolean);

    return lines.map((line) => {
        const [processId, name] = line.split(' ');

        return {
            processId,
            name,
        };
    });
};

const loadChildProcesses = (parentId) => {
    return loadProcesses(`ParentProcessId=${parentId}`);
};

const loadWatcherProcesses = async () => {
    const children = await loadChildProcesses(process.pid);
    const watchers = children.filter((child) => child.name === 'arduino-cli.exe');
    const childLists = await Promise.all(watchers.map((watcher) => loadChildProcesses(watcher.processId)));
    const discoveries = childLists.flat().filter((child) => DISCOVERY_NAME.test(child.name));

    return {
        watchers,
        discoveries,
    };
};

const formatNames = (processes) => {
    return processes.map((runningProcess) => runningProcess.name).join(', ');
};

const realWatcherStartsAndEnds = async () => {
    state.root = SOT_FOLDER;
    restartExtension();

    const portWatcher = src('board/portWatcher.js');

    portWatcher.setProjectActive(true);
    await waitFor(() => portWatcher.getPorts() !== null);

    const ports = portWatcher.getPorts();
    const { watchers, discoveries } = await loadWatcherProcesses();

    check('real watcher: port list after the startup', Array.isArray(ports), JSON.stringify(ports));
    check('real watcher: one arduino-cli', watchers.length === 1, formatNames(watchers));
    check('real watcher: discoveries running', discoveries.length > 0, formatNames(discoveries));

    portWatcher.setProjectActive(false);
    await waitFor(async () => {
        const { watchers: runningWatchers } = await loadWatcherProcesses();

        return runningWatchers.length === 0;
    });

    const discoveryFilter = discoveries
        .map((discovery) => `ProcessId=${discovery.processId}`)
        .join(' or ');
    const { watchers: remainingWatchers } = await loadWatcherProcesses();
    const remainingDiscoveries = await loadProcesses(discoveryFilter);

    check('project closed: arduino-cli ended', remainingWatchers.length === 0, formatNames(remainingWatchers));
    check('project closed: no discovery left', remainingDiscoveries.length === 0, formatNames(remainingDiscoveries));
};

// The process names (.exe) and the end of the whole tree (taskkill) are those of Windows
const getWatcherTests = () => {
    if (process.platform !== 'win32') {
        return [['skipped: needs Windows', () => check('runs only on Windows', true)]];
    }

    return isCliAvailable()
        ? [['real watcher starts and ends with the project', realWatcherStartsAndEnds]]
        : createSkippedTests('no SoT folder set up (VS Code setting arduinoSot.root or ARDUINO_SOT)');
};

module.exports = getWatcherTests();
