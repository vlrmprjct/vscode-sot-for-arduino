'use strict';

const vscode = require('vscode');
const { CONFIG_GLOB } = require('./project');

const ARDUINO_FILES = `{${CONFIG_GLOB},**/*.ino}`;
const IGNORED_FOLDERS = '**/node_modules/**';
const CONTEXT_KEY = 'arduinoSot.isArduinoWorkspace';


// package.json shows the package views and the project welcome texts depending on this context key
const watchArduinoWorkspace = (context) => {
    const arduinoFileWatcher = vscode.workspace.createFileSystemWatcher(ARDUINO_FILES);

    context.subscriptions.push(
        arduinoFileWatcher,
        arduinoFileWatcher.onDidCreate(updateArduinoWorkspace),
        arduinoFileWatcher.onDidDelete(updateArduinoWorkspace),
        vscode.workspace.onDidChangeWorkspaceFolders(updateArduinoWorkspace),
    );

    return updateArduinoWorkspace();
};

const updateArduinoWorkspace = async () => {
    const arduinoFiles = await vscode.workspace.findFiles(ARDUINO_FILES, IGNORED_FOLDERS, 1);
    const isArduinoWorkspace = arduinoFiles.length > 0;

    await vscode.commands.executeCommand('setContext', CONTEXT_KEY, isArduinoWorkspace);
};

module.exports = {
    IGNORED_FOLDERS,
    watchArduinoWorkspace,
};
