'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const projects = require('./projects');
const boardSelection = require('../board/boardSelection');
const { requireAnswer } = require('../common/commandFlow');
const { getSetting } = require('../common/settings');

const { l10n } = vscode;

const SKETCH_LINES = [
    'void setup() {',
    '',
    '}',
    '',
    'void loop() {',
    '',
    '}',
    '',
];


const createNewSketch = async () => {
    const projectDir = await selectProjectDir();
    const sketchFile = writeSketchFile(projectDir);
    const project = projects.createProject(projectDir, sketchFile);

    await selectBoardOrSkip(project);
    await openProjectFolder(projectDir, sketchFile);
};


const selectProjectDir = async () => {
    const [firstFolder] = vscode.workspace.workspaceFolders ?? [];
    const suggestedDir = firstFolder ? path.dirname(firstFolder.uri.fsPath) : undefined;

    const projectUri = await vscode.window.showSaveDialog({
        title: l10n.t('New sketch: place and name of the project folder'),
        saveLabel: l10n.t('Create project'),
        defaultUri: suggestedDir ? vscode.Uri.file(suggestedDir) : undefined,
    });
    const projectDir = requireAnswer(projectUri).fsPath;
    // The save dialog lets the user confirm an existing file, it would be overwritten
    const isTaken = fs.existsSync(projectDir);

    if (isTaken) {
        throw new Error(l10n.t('{0} already exists.', projectDir));
    }

    return projectDir;
};

// arduino-cli needs the main file named like its folder: <project>\<project>.ino or <project>\code\code.ino
const writeSketchFile = (projectDir) => {
    const sketchFolder = getSetting('newSketchFolder') ?? '';
    const sketchDir = path.join(projectDir, sketchFolder.trim());
    const sketchFile = path.join(sketchDir, `${path.basename(sketchDir)}.ino`);

    fs.mkdirSync(path.dirname(sketchFile), { recursive: true });
    fs.writeFileSync(sketchFile, SKETCH_LINES.join('\n'));

    return sketchFile;
};

const selectBoardOrSkip = async (project) => {
    try {
        await boardSelection.selectBoard(project);
    } catch (error) {
        if (!(error instanceof vscode.CancellationError)) {
            throw error;
        }
    }
};

// Changing the first folder of a workspace restarts all extensions, so a new project goes to the end
const openProjectFolder = async (projectDir, sketchFile) => {
    const projectUri = vscode.Uri.file(projectDir);
    const openFolderCount = vscode.workspace.workspaceFolders?.length ?? 0;

    if (vscode.workspace.workspaceFile) {
        vscode.workspace.updateWorkspaceFolders(openFolderCount, 0, { uri: projectUri });
        await vscode.window.showTextDocument(vscode.Uri.file(sketchFile));
        return;
    }

    await vscode.commands.executeCommand('vscode.openFolder', projectUri, {
        forceNewWindow: openFolderCount > 0,
    });
};

module.exports = {
    createNewSketch,
};
