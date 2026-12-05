'use strict';

const vscode = require('vscode');
const portSelection = require('../board/portSelection');
const { showQuickPickOrCancel } = require('../common/quickPick');
const { getSetting } = require('../common/settings');
const { Project } = require('../project/project');
const { MonitorSession } = require('./monitorSession');

const { l10n } = vscode;

const BAUDRATES = [
    300,
    1200,
    2400,
    4800,
    9600,
    19200,
    38400,
    57600,
    74880,
    115200,
    230400,
    250000,
    460800,
    500000,
    921600,
    1000000,
    2000000,
];
const REOPEN_DELAY_AFTER_UPLOAD_MILLISECONDS = 1500;

let workspaceStorage = null;
let currentSession = null;
let isPortNeededElsewhere = false;
const monitorChanged = new vscode.EventEmitter();


const initMonitor = (workspaceState) => {
    workspaceStorage = workspaceState;
};

const getBaudrate = (project) => {
    const savedBaudrate = workspaceStorage.get(getBaudrateKey(project));

    return savedBaudrate || getSetting('defaultBaudrate');
};

const isRunning = () => {
    return currentSession?.isRunning === true;
};

const formatMonitorState = (project) => {
    const state = isRunning() ? l10n.t('on') : l10n.t('off');

    return l10n.t('{0} baud · {1}', getBaudrate(project), state);
};

const toggleMonitor = async (project) => {
    if (isRunning()) {
        stopMonitor();
        return;
    }

    requireFreePort();

    if (!project.config.port) {
        await portSelection.selectPort(project);
    }

    await currentSession?.waitForEnd();
    startMonitorAfterWaiting(project);
};

const startMonitorAfterWaiting = (project) => {
    if (isRunning()) {
        return;
    }

    requireFreePort();
    openMonitor(project);
};

const requireFreePort = () => {
    if (isPortNeededElsewhere) {
        throw new Error(l10n.t('The monitor stays off while the board is written to or arduino-cli is updated.'));
    }
};

const selectBaudrate = async (project) => {
    const currentBaudrate = getBaudrate(project);

    const items = BAUDRATES.map((baudrate) => {
        return {
            label: String(baudrate),
            description: baudrate === currentBaudrate ? l10n.t('current') : '',
        };
    });

    const choice = await showQuickPickOrCancel(items, l10n.t('{0}: Baud rate', project.name));

    await workspaceStorage.update(getBaudrateKey(project), Number(choice.label));

    const isOwnMonitor = currentSession?.project.dir === project.dir;

    if (isOwnMonitor) {
        await restartMonitor();
    }
};

const restartMonitor = async () => {
    const project = await pauseMonitor();
    const canReopen = Boolean(project) && !isPortNeededElsewhere;

    if (canReopen) {
        reopenMonitor(project);
    }
};

const suspendMonitor = () => {
    isPortNeededElsewhere = true;

    return pauseMonitor();
};

const pauseMonitor = async () => {
    if (!isRunning()) {
        return null;
    }

    const session = currentSession;

    stopMonitor();
    await session.waitForEnd();

    return session.project;
};

const resumeMonitor = (projectToReopen) => {
    isPortNeededElsewhere = false;

    if (!projectToReopen) {
        return;
    }

    setTimeout(() => {
        const isClosedMeanwhile = !currentSession;
        const isStillWanted = !isPortNeededElsewhere && !isClosedMeanwhile && !isRunning();

        if (isStillWanted) {
            reopenMonitor(projectToReopen);
        }
    }, REOPEN_DELAY_AFTER_UPLOAD_MILLISECONDS).unref();
};

const forgetClosedTerminal = (terminal) => {
    if (currentSession?.terminal !== terminal) {
        return;
    }

    currentSession = null;
    monitorChanged.fire();
};

const stopMonitor = () => {
    if (!isRunning()) {
        return;
    }

    // Only the process ends: closing the terminal would also hide the panel (terminal.integrated.hideOnLastClosed)
    currentSession.stop();
    monitorChanged.fire();
};

const closeMonitor = () => {
    if (!currentSession) {
        return;
    }

    currentSession.dispose();
    currentSession = null;
    monitorChanged.fire();
};


// The new terminal opens before the old one closes, so the panel stays open
const openMonitor = (project) => {
    const previousSession = currentSession;
    const session = new MonitorSession({
        project,
        args: getMonitorArgs(project),
        header: l10n.t('{0} · {1} baud', project.config.port, getBaudrate(project)),
        onEnded: notifyIfCurrent,
    });

    session.show();
    currentSession = session;
    previousSession?.dispose();
    monitorChanged.fire();
};

// The stopped session kept the project of its start, a port chosen since then is only in the project file
const reopenMonitor = (project) => {
    openMonitor(new Project(project.dir));
};

const getMonitorArgs = (project) => {
    const args = [
        'monitor',
        '-p',
        project.config.port,
        '-c',
        `baudrate=${getBaudrate(project)}`,
        '--quiet',
    ];

    if (project.config.board) {
        args.push('-b', project.fqbn);
    }

    if (isTimestampEnabled()) {
        args.push('--timestamp');
    }

    return args;
};

const isTimestampEnabled = () => {
    return getSetting('monitorTimestamp') === true;
};

const notifyIfCurrent = (session) => {
    if (currentSession === session) {
        monitorChanged.fire();
    }
};

const getBaudrateKey = (project) => {
    return `baud:${project.dir}`;
};

module.exports = {
    initMonitor,
    getBaudrate,
    isRunning,
    formatMonitorState,
    toggleMonitor,
    selectBaudrate,
    restartMonitor,
    suspendMonitor,
    resumeMonitor,
    forgetClosedTerminal,
    closeMonitor,
    onDidChange: monitorChanged.event,
};
