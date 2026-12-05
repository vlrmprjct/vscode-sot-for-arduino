'use strict';

const vscode = require('vscode');
const fs = require('fs');
const cli = require('../cli/cli');
const { log } = require('../cli/cliLog');
const { WatchOutput } = require('./watchOutput');

const WATCH_ARGS = [
    'board',
    'list',
    '--watch',
    '--format',
    'json',
    '--log',
    '--log-level',
    'debug',
    '--log-format',
    'json',
];
// Measured: the reports of connected ports follow the running discoveries within 100 ms
const REPORT_WAIT_MILLISECONDS = 1000;
// Only if the debug log does not say when the discoveries are running (another arduino-cli version).
// Measured: with the catalog loads of the extension start the discoveries run only after 24 s.
const FALLBACK_READY_MILLISECONDS = 90000;
// The port comes first, catalogs and update hints may follow later.
// Measured: the watcher alone reports after 5 to 10 s, longer only together with other queries.
const QUERY_DELAY_LIMIT_MILLISECONDS = 15000;
const STOP_WAIT_LIMIT_MILLISECONDS = 5000;

const portsChanged = new vscode.EventEmitter();
const detectedPorts = new Map();

let watcherProcess = null;
let isReady = false;
let isWanted = false;
let isPaused = false;
let haveQueriesWaited = false;
let lastListedPorts = [];


// Only these calls start a watcher again, a crashed one does not restart itself in a loop
const setProjectActive = (isProjectActive) => {
    isWanted = isProjectActive;
    updateWatcher();
};

const updateWatcher = () => {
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
    const output = new WatchOutput({
        onEvent: whileCurrent(applyEvent),
        onDiscoveriesRunning: () => setTimeout(whileCurrent(markReadyIfWaiting), REPORT_WAIT_MILLISECONDS),
    });

    watcherProcess = startedProcess;
    startedProcess.stdout.on('data', output.readText);
    // Unread error output would fill the pipe until arduino-cli blocks and reports no more ports
    startedProcess.stderr.on('data', (text) => log.warn(`arduino-cli board list --watch: ${text.trim()}`));
    startedProcess.on('error', whileCurrent(forgetPorts));
    startedProcess.on('close', whileCurrent(forgetPorts));

    setTimeout(whileCurrent(markReadyIfWaiting), FALLBACK_READY_MILLISECONDS);
    delayQueriesOnFirstStart();
};

// Only at the start of the extension the port comes first.
// After an installation the watcher starts again, then the user waits for the new package list, not for the port.
const delayQueriesOnFirstStart = () => {
    if (haveQueriesWaited) {
        return;
    }

    haveQueriesWaited = true;
    cli.delayQueriesUntil(Promise.race([
        loadPorts(),
        waitMilliseconds(QUERY_DELAY_LIMIT_MILLISECONDS),
    ]));
};

const waitMilliseconds = (milliseconds) => {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
};

const stop = () => {
    const stoppedProcess = watcherProcess;

    if (!stoppedProcess) {
        return;
    }

    forgetPorts();
    cli.stopProcess(stoppedProcess);
};

// Installations replace the discovery tools and arduino-cli itself, Windows refuses that while they run
const runPaused = async (task) => {
    isPaused = true;
    await stopAndWaitForEnd();

    try {
        return await task();
    } finally {
        isPaused = false;
        updateWatcher();
    }
};

// A watcher that does not end within the limit must not block the installation for ever
const stopAndWaitForEnd = async () => {
    const stoppedProcess = watcherProcess;

    if (!stoppedProcess) {
        return;
    }

    const processEnded = new Promise((resolve) => {
        stoppedProcess.once('close', resolve);
    });

    stop();
    await Promise.race([
        processEnded,
        waitMilliseconds(STOP_WAIT_LIMIT_MILLISECONDS),
    ]);
};

const forgetPorts = () => {
    watcherProcess = null;
    isReady = false;
    detectedPorts.clear();
    portsChanged.fire();
};

const markReady = () => {
    isReady = true;
    portsChanged.fire();
};

// A port report usually makes the watcher ready before the timers, they then change nothing
const markReadyIfWaiting = () => {
    if (!isReady) {
        markReady();
    }
};

const applyEvent = ({ eventType, error, ...detectedPort }) => {
    const address = detectedPort.port?.address;
    const changePort = {
        add: () => detectedPorts.set(address, detectedPort),
        remove: () => detectedPorts.delete(address),
        error: () => log.warn(`arduino-cli board list --watch: ${error}`),
    };

    changePort[eventType]?.();
    markReady();
};

// Before the first report the ports are unknown, a port is then not reported missing
const isPortMissing = (port) => {
    return isReady && Boolean(port) && !detectedPorts.has(port);
};

const getPorts = () => {
    return isReady ? [...detectedPorts.values()] : null;
};

// A second "board list" during the start would load all platforms once more and slow both down
const loadPorts = async () => {
    while (watcherProcess && !isReady) {
        await waitForChange();
    }

    return getPorts();
};

const getLastDetectedPorts = () => {
    return getPorts() ?? lastListedPorts;
};

// Without a running watcher (no project, installation) the discoveries have to run once
const detectPorts = async () => {
    const watchedPorts = await loadPorts();

    if (watchedPorts) {
        return watchedPorts;
    }

    const boardList = await cli.runJson([
        'board',
        'list',
    ]);

    lastListedPorts = boardList.detected_ports ?? [];

    return lastListedPorts;
};

const waitForChange = () => {
    return new Promise((resolve) => {
        const subscription = portsChanged.event(() => {
            subscription.dispose();
            resolve();
        });
    });
};

module.exports = {
    onDidChange: portsChanged.event,
    setProjectActive,
    stop,
    runPaused,
    isPortMissing,
    getPorts,
    loadPorts,
    getLastDetectedPorts,
    detectPorts,
};
