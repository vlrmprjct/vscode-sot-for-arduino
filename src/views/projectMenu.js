'use strict';

const vscode = require('vscode');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');
const { createSeparator, showQuickPickOrCancel } = require('../common/quickPick');
const { BUILD_ACTIONS, formatKeyHint } = require('./buildActions');

const { l10n } = vscode;


const showProjectMenu = async (project) => {
    const choice = await showQuickPickOrCancel(getMenuItems(project), project.name);

    await vscode.commands.executeCommand(choice.command);
};

const getMenuItems = (project) => {
    const { board, port, programmer } = project.config;
    const monitorAction = monitor.isRunning() ? l10n.t('Stop serial monitor') : l10n.t('Start serial monitor');

    return [
        {
            label: `$(chip) ${l10n.t('Board')}`,
            description: board ? boardData.getBoardName(board) : l10n.t('not selected'),
            command: 'arduinoSot.selectBoard',
        },
        {
            label: `$(plug) ${l10n.t('Port')}`,
            description: port || l10n.t('not selected'),
            command: 'arduinoSot.selectPort',
        },
        {
            label: `$(settings) ${l10n.t('Board options')}`,
            description: project.config.configuration ?? '',
            command: 'arduinoSot.boardOptions',
        },
        {
            label: `$(tools) ${l10n.t('Programmer')}`,
            description: programmer || l10n.t('not selected'),
            command: 'arduinoSot.selectProgrammer',
        },
        createSeparator(),
        {
            label: `${BUILD_ACTIONS.compile.icon} ${l10n.t('Compile')}`,
            description: formatKeyHint(BUILD_ACTIONS.compile.key),
            command: 'arduinoSot.compile',
        },
        {
            label: `${BUILD_ACTIONS.upload.icon} ${l10n.t('Upload')}`,
            description: formatKeyHint(BUILD_ACTIONS.upload.key),
            command: 'arduinoSot.upload',
        },
        {
            label: `${BUILD_ACTIONS.upload.icon} ${l10n.t('Upload Using Programmer')}`,
            command: 'arduinoSot.uploadProgrammer',
        },
        {
            label: `$(flame) ${l10n.t('Burn Bootloader')}`,
            command: 'arduinoSot.burnBootloader',
        },
        createSeparator(),
        {
            label: `$(terminal) ${monitorAction}`,
            command: 'arduinoSot.monitor',
        },
        {
            label: `$(dashboard) ${l10n.t('Baud rate')}`,
            description: `${monitor.getBaudrate(project)}`,
            command: 'arduinoSot.baudrate',
        },
    ];
};

module.exports = {
    showProjectMenu,
};
