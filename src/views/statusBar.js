'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const boardData = require('../board/boardData');
const uploadMethod = require('../board/uploadMethod');
const monitor = require('../monitor/monitor');
const memoryUsage = require('../build/memoryUsage');
const portWatcher = require('../board/portWatcher');
const projectChanges = require('./projectChanges');
const { BUILD_ACTIONS, formatKeyHint } = require('./buildActions');
const { getSetting, isSettingChanged } = require('../common/settings');

const { l10n } = vscode;

const WARNING_BACKGROUND = new vscode.ThemeColor('statusBarItem.warningBackground');
const TEXT_COLOR = new vscode.ThemeColor('arduinoSot.statusBarForeground');
const WARNING_TEXT_COLOR = new vscode.ThemeColor('arduinoSot.statusBarWarningForeground');
const HIGHEST_PRIORITY = 100;

// Every item has its own id and name, so users can hide single items with a right click on the status bar
const ITEM_DEFINITIONS = {
    project: {
        name: l10n.t('Arduino: Project'),
        command: 'arduinoSot.boardOptions',
        tooltip: l10n.t('Board options'),
    },
    summary: {
        name: l10n.t('Arduino: Project'),
        command: 'arduinoSot.projectMenu',
    },
    board: {
        name: l10n.t('Arduino: Board'),
        command: 'arduinoSot.selectBoard',
        tooltip: l10n.t('Select board'),
    },
    port: {
        name: l10n.t('Arduino: Port'),
        command: 'arduinoSot.selectPort',
        tooltip: l10n.t('Select port'),
    },
    compile: {
        name: l10n.t('Arduino: Compile'),
        command: 'arduinoSot.compile',
        tooltip: l10n.t('Compile'),
        text: BUILD_ACTIONS.compile.icon,
        key: BUILD_ACTIONS.compile.key,
    },
    upload: {
        name: l10n.t('Arduino: Upload'),
        command: 'arduinoSot.upload',
        tooltip: l10n.t('Upload'),
        text: BUILD_ACTIONS.upload.icon,
        key: BUILD_ACTIONS.upload.key,
    },
    monitor: {
        name: l10n.t('Arduino: Serial Monitor'),
        command: 'arduinoSot.monitor',
        tooltip: l10n.t('Serial monitor on/off'),
    },
    usage: {
        name: l10n.t('Arduino: Memory Usage'),
        tooltip: '',
    },
};

const LAYOUTS = {
    full: [
        'project',
        'board',
        'port',
        'compile',
        'upload',
        'monitor',
        'usage',
    ],
    compact: [
        'summary',
        'compile',
        'upload',
    ],
};

const ALIGNMENTS = {
    left: vscode.StatusBarAlignment.Left,
    right: vscode.StatusBarAlignment.Right,
};

const statusBarItems = new Map();

let shownProjectDir = '';


const createStatusBar = (context) => {
    context.subscriptions.push(
        projectChanges.onDidChange(refreshStatusBar),
        vscode.workspace.onDidChangeConfiguration(rebuildOnLayoutChange),
        { dispose: disposeItems },
    );

    createItems();
    refreshStatusBar();
};

const refreshStatusBar = () => {
    const project = projects.loadActiveProject();

    shownProjectDir = project?.dir ?? '';

    if (!project) {
        setStatusBarVisible(false);
        return;
    }

    showProject(project);
    showPortPresence(project);
    setStatusBarVisible(true);
    showUsage(project);
    showUploadMethod(project);
};


const rebuildOnLayoutChange = (change) => {
    if (!isSettingChanged(change, 'statusBar', 'statusBarAlignment', 'statusBarColor')) {
        return;
    }

    disposeItems();
    createItems();
    refreshStatusBar();
};

// VS Code keeps the side of an item id it already knows and ignores a new alignment,
// so the side is part of the id
const createItems = () => {
    const itemIds = LAYOUTS[getSetting('statusBar')] ?? LAYOUTS.full;
    const side = getSetting('statusBarAlignment') === 'right' ? 'right' : 'left';
    const textColor = getTextColor();

    for (const [position, id] of itemIds.entries()) {
        const definition = ITEM_DEFINITIONS[id];
        const itemId = `arduinoSot.${id}.${side}`;
        const item = vscode.window.createStatusBarItem(itemId, ALIGNMENTS[side], HIGHEST_PRIORITY - position);

        item.name = definition.name;
        item.command = definition.command;
        item.tooltip = formatTooltipWithKey(definition.tooltip, definition.key);
        item.text = definition.text ?? '';
        item.color = textColor;

        statusBarItems.set(id, item);
    }
};

const disposeItems = () => {
    for (const item of statusBarItems.values()) {
        item.dispose();
    }

    statusBarItems.clear();
};

const setStatusBarVisible = (isVisible) => {
    for (const item of statusBarItems.values()) {
        if (isVisible) {
            item.show();
        } else {
            item.hide();
        }
    }

    vscode.commands.executeCommand('setContext', 'arduinoSot.hasProject', isVisible);
};

const showProject = (project) => {
    const itemTexts = getItemTexts(project);

    for (const [id, item] of statusBarItems) {
        const hasText = id in itemTexts;

        if (hasText) {
            item.text = itemTexts[id];
        }
    }

    const summaryItem = statusBarItems.get('summary');

    if (summaryItem) {
        summaryItem.tooltip = formatSummaryTooltip(project);
        summaryItem.backgroundColor = getUsageBackground(project);
    }
};

const showPortPresence = (project) => {
    const portItem = statusBarItems.get('port');

    if (!portItem) {
        return;
    }

    const { port } = project.config;
    const isMissing = portWatcher.isPortMissing(port);

    portItem.color = isMissing ? WARNING_TEXT_COLOR : getTextColor();
    portItem.tooltip = isMissing ? formatMissingPort(port) : ITEM_DEFINITIONS.port.tooltip;
};

const getTextColor = () => {
    return getSetting('statusBarColor') === false ? undefined : TEXT_COLOR;
};

const showUploadMethod = async (project) => {
    const { tooltip, key } = ITEM_DEFINITIONS.upload;
    const usesProgrammer = Boolean(project.config.board) && await uploadMethod.needsProgrammerForUpload(project);
    const uploadTooltip = usesProgrammer ? l10n.t('Upload Using Programmer') : tooltip;
    const uploadItem = statusBarItems.get('upload');
    const isStillShown = project.dir === shownProjectDir;

    if (uploadItem && isStillShown) {
        uploadItem.tooltip = formatTooltipWithKey(uploadTooltip, key);
    }
};

const getItemTexts = (project) => {
    const boardText = getBoardText(project);
    const { port } = project.config;
    const portText = port || l10n.t('Select port');
    // Without a saved port the plug would look like a connection, the warning color stays for a missing one
    const isWithoutConnection = !port || portWatcher.isPortMissing(port);
    const portIcon = isWithoutConnection ? '$(debug-disconnect)' : '$(plug)';
    const summaryPortText = isWithoutConnection ? `$(debug-disconnect) ${portText}` : portText;
    const monitorIcon = monitor.isRunning() ? '$(debug-disconnect)' : '$(terminal)';
    const runningMonitorIcon = monitor.isRunning() ? ' $(debug-disconnect)' : '';

    return {
        project: `$(chip) ${project.name}`,
        summary: `$(chip) ${boardText} · ${summaryPortText}${runningMonitorIcon}`,
        board: boardText,
        port: `${portIcon} ${portText}`,
        monitor: `${monitorIcon} ${l10n.t('Monitor')}`,
    };
};

const getBoardText = (project) => {
    const { board: fqbn } = project.config;

    return fqbn ? boardData.getBoardName(fqbn) : `$(warning) ${l10n.t('Select board')}`;
};

const formatSummaryTooltip = (project) => {
    const lastUsage = memoryUsage.getUsage(project);
    const usageLines = Object.keys(lastUsage).map((memoryType) => {
        return memoryUsage.formatBytes(memoryType, lastUsage[memoryType]);
    });

    const lines = [
        project.name,
        `${l10n.t('Board')}: ${getBoardText(project)}`,
        `${l10n.t('Port')}: ${formatPortState(project)}`,
        `${l10n.t('Monitor')}: ${monitor.formatMonitorState(project)}`,
        ...usageLines,
        '',
        l10n.t('Click for all project actions'),
    ];

    return lines.join('\n');
};

const formatPortState = (project) => {
    const { port } = project.config;

    if (portWatcher.isPortMissing(port)) {
        return formatMissingPort(port);
    }

    return port || l10n.t('not selected');
};

const formatMissingPort = (port) => {
    return l10n.t('{0} is not connected', port);
};

const showUsage = (project) => {
    const usageItem = statusBarItems.get('usage');

    if (!usageItem) {
        return;
    }

    const lastUsage = memoryUsage.getUsage(project);
    const memoryTypes = Object.keys(lastUsage);

    if (memoryTypes.length === 0) {
        usageItem.hide();
        return;
    }

    const texts = memoryTypes.map((memoryType) => formatUsageText(memoryType, lastUsage[memoryType]));
    const byteLines = memoryTypes.map((memoryType) => memoryUsage.formatBytes(memoryType, lastUsage[memoryType]));

    usageItem.text = texts.join('  ');

    const tooltipLines = [
        l10n.t('Memory usage of the last build'),
        ...byteLines,
    ];

    usageItem.tooltip = tooltipLines.join('\n');
    usageItem.backgroundColor = getUsageBackground(project);
};

const getUsageBackground = (project) => {
    const lastUsage = memoryUsage.getUsage(project);
    const isAnyCritical = Object.values(lastUsage).some(memoryUsage.isCritical);

    return isAnyCritical ? WARNING_BACKGROUND : undefined;
};

const formatUsageText = (memoryType, typeUsage) => {
    const memory = memoryUsage.MEMORY_TYPES[memoryType];

    return `$(${memory.icon}) ${memory.name} ${typeUsage.percent}%`;
};

const formatTooltipWithKey = (tooltip, key) => {
    if (!key) {
        return tooltip;
    }

    return `${tooltip} (${formatKeyHint(key)})`;
};

module.exports = {
    createStatusBar,
    refreshStatusBar,
};
