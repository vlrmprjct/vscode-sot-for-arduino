'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');
const memoryUsage = require('../build/memoryUsage');
const projectChanges = require('./projectChanges');

const { l10n } = vscode;
const { None, Collapsed } = vscode.TreeItemCollapsibleState;

const VIEW_ID = 'arduinoSot.project';
const WARNING_COLOR = new vscode.ThemeColor('list.warningForeground');

const treeChanged = new vscode.EventEmitter();


const register = (context) => {
    const view = vscode.window.createTreeView(VIEW_ID, { treeDataProvider });

    const refresh = () => {
        const project = projects.loadActiveProject();

        view.description = project ? project.name : '';
        treeChanged.fire();
    };

    context.subscriptions.push(view, treeChanged, projectChanges.onDidChange(refresh));
    refresh();

    return treeDataProvider;
};

const treeDataProvider = {
    onDidChangeTreeData: treeChanged.event,

    getTreeItem: (item) => {
        return item;
    },

    getChildren: async (boardOptionsRow) => {
        const project = projects.loadActiveProject();

        if (!project) {
            return [];
        }

        const rows = boardOptionsRow ? await loadBoardOptionRows(project) : getRootRows(project);

        return rows.map((row) => createTreeItem(project, row));
    },
};

const createTreeItem = (project, row) => {
    const item = new vscode.TreeItem(row.label, row.collapsible ?? None);

    item.id = `${project.dir}|${row.id}`;
    item.description = row.value;
    item.tooltip = formatTooltip(row);
    item.contextValue = row.contextValue;

    if (row.icon) {
        item.iconPath = new vscode.ThemeIcon(row.icon, row.color);
    }

    if (row.command) {
        item.command = {
            command: row.command,
            title: row.label,
            arguments: row.commandArgs ?? [],
        };
    }

    return item;
};

const formatTooltip = (row) => {
    if (row.tooltip) {
        return row.tooltip;
    }

    if (row.value) {
        return `${row.label}: ${row.value}`;
    }

    return row.label;
};


const getRootRows = (project) => {
    const rows = [
        getBoardRow(project),
        getPortRow(project),
        getProgrammerRow(project),
    ];

    const hasBoard = Boolean(project.config.board);

    if (hasBoard) {
        rows.push(getBoardOptionsRow());
    }

    rows.push(...getMemoryRows(project));
    rows.push(getMonitorRow(project));

    return rows;
};

const getBoardRow = (project) => {
    const { board: fqbn } = project.config;
    const boardName = fqbn ? boardData.getBoardName(fqbn) : '';

    return {
        id: 'board',
        label: l10n.t('Board'),
        icon: 'chip',
        value: formatValueOrNotSelected(boardName),
        command: 'arduinoSot.selectBoard',
    };
};

const getPortRow = (project) => {
    return {
        id: 'port',
        label: l10n.t('Port'),
        icon: 'plug',
        value: formatValueOrNotSelected(project.config.port),
        command: 'arduinoSot.selectPort',
    };
};

const getProgrammerRow = (project) => {
    return {
        id: 'programmer',
        label: l10n.t('Programmer'),
        icon: 'tools',
        value: formatValueOrNotSelected(project.config.programmer),
        command: 'arduinoSot.selectProgrammer',
    };
};

const getBoardOptionsRow = () => {
    return {
        id: 'options',
        label: l10n.t('Board options'),
        icon: 'settings',
        value: '',
        collapsible: Collapsed,
    };
};

const getMemoryRows = (project) => {
    const lastUsage = memoryUsage.getUsage(project);
    const rows = [];

    for (const [memoryType, typeUsage] of Object.entries(lastUsage)) {
        const memory = memoryUsage.MEMORY_TYPES[memoryType];

        rows.push({
            id: memoryType,
            label: memory.name,
            icon: memory.icon,
            value: `${typeUsage.percent} %`,
            tooltip: memoryUsage.formatBytes(memoryType, typeUsage),
            color: memoryUsage.isCritical(typeUsage) ? WARNING_COLOR : undefined,
        });
    }

    return rows;
};

const getMonitorRow = (project) => {
    return {
        id: 'monitor',
        label: l10n.t('Monitor'),
        icon: monitor.isRunning() ? 'debug-disconnect' : 'terminal',
        value: monitor.formatMonitorState(project),
        command: 'arduinoSot.monitor',
        contextValue: 'monitor',
    };
};

const formatValueOrNotSelected = (value) => {
    return value || l10n.t('not selected');
};


const loadBoardOptionRows = async (project) => {
    try {
        const boardOptions = await boardData.loadBoardOptions(project);

        if (boardOptions.length === 0) {
            return [getMessageRow(l10n.t('This board has no options.'))];
        }

        return boardOptions.map((boardOption) => getBoardOptionRow(project, boardOption));
    } catch (error) {
        return [getMessageRow(error.message)];
    }
};

const getBoardOptionRow = (project, boardOption) => {
    const { option: optionKey, option_label: optionLabel } = boardOption;
    const currentValue = boardData.getCurrentOptionValue(project, boardOption);

    return {
        id: `option.${optionKey}`,
        label: optionLabel,
        value: currentValue.value_label,
        command: 'arduinoSot.boardOption',
        commandArgs: [optionKey],
    };
};

const getMessageRow = (message) => {
    return {
        id: 'options.message',
        label: message,
        icon: 'info',
    };
};

module.exports = { register };
