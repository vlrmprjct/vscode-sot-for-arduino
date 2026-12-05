'use strict';

const vscode = require('vscode');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');

const { l10n } = vscode;


// Status bar, project view and project menu show the same values of the project
const formatSelection = (value) => {
    return value || l10n.t('not selected');
};

const formatBoardSelection = (project) => {
    const { board: fqbn } = project.config;

    return formatSelection(fqbn ? boardData.getBoardName(fqbn) : '');
};

const getMonitorIcon = () => {
    return monitor.isRunning() ? 'debug-disconnect' : 'terminal';
};

module.exports = {
    formatSelection,
    formatBoardSelection,
    getMonitorIcon,
};
