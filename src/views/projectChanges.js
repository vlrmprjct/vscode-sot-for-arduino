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
        configWatcher.onDidCreate(notifyProjectChange),
        configWatcher.onDidDelete(notifyProjectChange),
        vscode.window.onDidChangeActiveTextEditor(switchActiveProject),
        monitor.onDidChange(notifyChange),
        boardData.onDidChangeBoardNames(notifyChange),
        portWatcher.onDidChange(notifyChange),
    );

    updatePortWatcher();
};

const switchActiveProject = () => {
    projects.rememberActiveProject();
    notifyProjectChange();
};

// Status bar and project view get the project of the event, so it is read once and not by every listener
const notifyChange = () => {
    projectChanged.fire(projects.loadActiveProject());
};

const notifyProjectChange = () => {
    updatePortWatcher();
    notifyChange();
};

// The watcher needs about 100 MB, it runs only while a project is active
const updatePortWatcher = () => {
    portWatcher.setProjectActive(projects.hasActiveProject());
};

module.exports = {
    onDidChange: projectChanged.event,
    notifyChange,
    updatePortWatcher,
    watchForChanges,
};
