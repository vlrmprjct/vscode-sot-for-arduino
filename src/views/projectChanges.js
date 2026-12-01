'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const { CONFIG_GLOB } = require('../project/project');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');
const portWatcher = require('../board/portWatcher');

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
        portWatcher.onDidChange(notifyChange),
    );
};

const switchActiveProject = () => {
    projects.rememberActiveProject();
    notifyChange();
};

const notifyChange = () => {
    projectChanged.fire();
};

module.exports = {
    onDidChange: projectChanged.event,
    notifyChange,
    watchForChanges,
};
