'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const { CONFIG_GLOB } = require('../project/project');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');
const portPresence = require('../board/portPresence');

const projectChanged = new vscode.EventEmitter();


const watchForChanges = (context) => {
    const configWatcher = vscode.workspace.createFileSystemWatcher(CONFIG_GLOB);

    context.subscriptions.push(
        projectChanged,
        configWatcher,
        configWatcher.onDidChange(notifyChange),
        configWatcher.onDidCreate(notifyChange),
        configWatcher.onDidDelete(notifyChange),
        vscode.window.onDidChangeActiveTextEditor(switchActiveProject),
        monitor.onDidChange(notifyChange),
        boardData.onDidChangeBoardNames(notifyChange),
        portPresence.onDidChange(notifyChange),
        vscode.window.onDidChangeWindowState(updatePortsOnFocus),
    );

    portPresence.updatePresentPorts();
};

const switchActiveProject = () => {
    projects.rememberActiveProject();
    notifyChange();
    portPresence.updatePresentPorts();
};

// Plugging in a board usually happens outside VS Code, the check runs on the way back instead of a timer
const updatePortsOnFocus = (windowState) => {
    if (windowState.focused) {
        portPresence.updatePresentPorts();
    }
};

const notifyChange = () => {
    projectChanged.fire();
};

module.exports = {
    onDidChange: projectChanged.event,
    notifyChange,
    watchForChanges,
};
