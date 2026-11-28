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
const INVALID_NAME_CHARACTERS = /[<>:"/\\|?*]/;


const createNewSketch = async () => {
    const parentDir = await selectParentDir();
    const projectName = await selectProjectName(parentDir);
    const projectDir = path.join(parentDir, projectName);
    const sketchFile = writeSketchFile(projectDir);
    const project = projects.createProject(projectDir, sketchFile);

    await selectBoardOrSkip(project);
    await openProjectFolder(projectDir, sketchFile);
};


const selectParentDir = async () => {
    const [firstFolder] = vscode.workspace.workspaceFolders ?? [];
    const suggestedDir = firstFolder ? path.dirname(firstFolder.uri.fsPath) : undefined;

    const folders = await vscode.window.showOpenDialog({
        title: l10n.t('New sketch: folder for the project'),
        openLabel: l10n.t('Create project here'),
        canSelectFiles: false,
        canSelectFolders: true,
        defaultUri: suggestedDir ? vscode.Uri.file(suggestedDir) : undefined,
    });

    const [parentFolder] = requireAnswer(folders);

    return parentFolder.fsPath;
};

const selectProjectName = async (parentDir) => {
    const validateName = (text) => {
        const name = text.trim();

        if (!name) {
            return l10n.t('Enter a name.');
        }

        if (INVALID_NAME_CHARACTERS.test(name)) {
            return l10n.t('A folder name cannot contain < > : " / \\ | ? *');
        }

        if (fs.existsSync(path.join(parentDir, name))) {
            return l10n.t('{0} already exists.', path.join(parentDir, name));
        }

        return undefined;
    };

    const answer = await vscode.window.showInputBox({
        title: l10n.t('New sketch'),
        prompt: l10n.t('Project name (becomes the folder name in {0})', parentDir),
        ignoreFocusOut: true,
        validateInput: validateName,
    });

    return requireAnswer(answer).trim();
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
