'use strict';

const vscode = require('vscode');
const fs = require('fs');
const cli = require('../cli/cli');

const WATCH_ARGS = [
    'board',
    'list',
    '--watch',
    '--format',
    'json',
];
// The discoveries report the ports already connected right after their start, there is no end marker
const STARTUP_MILLISECONDS = 3000;
// The events are indented JSON objects, a closing brace at the line start ends one
const EVENT_END = /^\}\r?$/m;

const portsChanged = new vscode.EventEmitter();
const detectedPorts = new Map();

let watcherProcess = null;
let pendingText = '';
let isReady = false;
let isWanted = false;
let isPaused = false;


// Only these calls start a watcher again, a crashed one does not restart itself in a loop
const watchPorts = (isProjectActive) => {
    isWanted = isProjectActive;
    syncWatcher();
};

const syncWatcher = () => {
    const switchWatcher = isWanted && !isPaused ? start : stop;

    switchWatcher();
};

// A Node child process ends with VS Code on Windows, even after a crash, and takes the discoveries with it
const start = () => {
    const canWatch = !watcherProcess && Boolean(cli.getRoot()) && fs.existsSync(cli.getDirs().cli);

    if (!canWatch) {
        return;
    }

    const startedProcess = cli.spawnCli(WATCH_ARGS);
    // A stopped watcher can still report, only the current one counts
    const whileCurrent = (handler) => {
        return (...args) => {
            if (startedProcess === watcherProcess) {
                handler(...args);
            }
        };
    };

    watcherProcess = startedProcess;
    startedProcess.stdout.on('data', whileCurrent(applyEvents));
    startedProcess.on('error', whileCurrent(forgetPorts));
    startedProcess.on('close', whileCurrent(forgetPorts));

    setTimeout(whileCurrent(markReady), STARTUP_MILLISECONDS);
};

const stop = () => {
    const stoppedProcess = watcherProcess;

    if (!stoppedProcess) {
        return;
    }

    forgetPorts();
    cli.stopProcess(stoppedProcess);
};

// Installations replace the discovery tools, Windows refuses that while they run
const runPaused = async (task) => {
    isPaused = true;
    syncWatcher();

    try {
        return await task();
    } finally {
        isPaused = false;
        syncWatcher();
    }
};

const forgetPorts = () => {
    watcherProcess = null;
    pendingText = '';
    isReady = false;
    detectedPorts.clear();
    portsChanged.fire();
};

const markReady = () => {
    isReady = true;
    portsChanged.fire();
};

const applyEvents = (text) => {
    const parts = `${pendingText}${text}`.split(EVENT_END);

    pendingText = parts.pop();

    for (const part of parts) {
        applyEvent(JSON.parse(`${part}}`));
    }

    portsChanged.fire();
};

const applyEvent = ({ eventType, ...detectedPort }) => {
    const { address } = detectedPort.port;
    const changePort = {
        add: () => detectedPorts.set(address, detectedPort),
        remove: () => detectedPorts.delete(address),
    };

    changePort[eventType]?.();
};

// Before the first report the ports are unknown, a port is then not reported missing
const isPortMissing = (port) => {
    return isReady && Boolean(port) && !detectedPorts.has(port);
};

const getPorts = () => {
    return isReady ? [...detectedPorts.values()] : null;
};

module.exports = {
    onDidChange: portsChanged.event,
    watchPorts,
    stop,
    runPaused,
    isPortMissing,
    getPorts,
};
