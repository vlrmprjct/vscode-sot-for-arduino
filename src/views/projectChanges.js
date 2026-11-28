'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const boardData = require('../board/boardData');
const monitor = require('../monitor/monitor');

const projectChanged = new vscode.EventEmitter();


const watchForChanges = (context) => {
    const configGlob = `**/${projects.CONFIG_FILE.replace(/\\/g, '/')}`;
    const configWatcher = vscode.workspace.createFileSystemWatcher(configGlob);

    context.subscriptions.push(
        projectChanged,
        configWatcher,
        configWatcher.onDidChange(notifyChange),
        configWatcher.onDidCreate(notifyChange),
        configWatcher.onDidDelete(notifyChange),
        vscode.window.onDidChangeActiveTextEditor(switchActiveProject),
        monitor.onDidChange(notifyChange),
        boardData.onDidChangeBoardNames(notifyChange),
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
