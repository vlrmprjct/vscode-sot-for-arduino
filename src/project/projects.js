'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { cancelCommand, requireAnswer } = require('../common/commandFlow');
const { readJsonFileOrDefault, writeJsonFile } = require('../common/jsonFile');
const { CONFIG_FILE, Project, toPortablePath } = require('./project');

const { l10n } = vscode;

const LAST_PROJECT_KEY = 'lastActiveProjectDir';

let lastActiveProjectDir = null;
let workspaceStorage = null;
const reportedErrors = new Set();


const initProjects = (workspaceState) => {
    workspaceStorage = workspaceState;
    lastActiveProjectDir = workspaceState.get(LAST_PROJECT_KEY) ?? loadFirstProjectFolder() ?? null;
};

const loadActiveProject = () => {
    const projectDir = loadActiveProjectDir();

    if (!isProjectDir(projectDir)) {
        return null;
    }

    return loadProject(projectDir);
};

const isProjectDir = (dir) => {
    return Boolean(dir) && hasConfigFile(dir);
};

const rememberActiveProject = () => {
    setLastActiveProjectDir(loadActiveProjectDir());
};

const requireActiveProject = async (setUpProject) => {
    const projectDir = loadActiveProjectDir();

    if (isProjectDir(projectDir)) {
        return openProject(projectDir);
    }

    const isSketchOpen = getActiveEditorFile().endsWith('.ino');

    if (!isSketchOpen) {
        vscode.window.showWarningMessage(l10n.t('Arduino: Open a file of the project first.'));
        cancelCommand();
    }

    const answer = await vscode.window.showWarningMessage(
        l10n.t('Arduino: This file does not belong to a project.'),
        l10n.t('Set Up Project'),
    );

    requireAnswer(answer);

    return requireAnswer(await setUpProject());
};

const createProjectForActiveSketch = () => {
    const sketchFile = getActiveEditorFile();

    if (!sketchFile.endsWith('.ino')) {
        vscode.window.showWarningMessage(l10n.t('Arduino: Open the main .ino file first.'));
        cancelCommand();
    }

    const project = createProject(getNewProjectDir(sketchFile), sketchFile);

    setLastActiveProjectDir(project.dir);

    return project;
};


const setLastActiveProjectDir = (dir) => {
    if (dir === lastActiveProjectDir) {
        return;
    }

    lastActiveProjectDir = dir;
    workspaceStorage?.update(LAST_PROJECT_KEY, dir ?? undefined);
};

const loadFirstProjectFolder = () => {
    const folders = vscode.workspace.workspaceFolders ?? [];

    const folderDirs = folders.map((folder) => folder.uri.fsPath);

    return folderDirs.find(hasConfigFile);
};


const getActiveEditorFile = () => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const isLocalFile = uri?.scheme === 'file';

    return isLocalFile ? uri.fsPath : '';
};

const getWorkspaceFolder = (file) => {
    return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file))?.uri.fsPath;
};

const hasConfigFile = (dir) => {
    return fs.existsSync(path.join(dir, CONFIG_FILE));
};

const loadActiveProjectDir = () => {
    const editorFile = getActiveEditorFile();
    const editorProjectDir = editorFile ? loadProjectDirForFile(editorFile) : null;

    if (editorProjectDir) {
        return editorProjectDir;
    }

    const isSketchWithoutProject = editorFile.endsWith('.ino');

    return isSketchWithoutProject ? null : lastActiveProjectDir;
};

const loadProjectDirForFile = (file) => {
    const searchEnd = getWorkspaceFolder(file) ?? path.parse(file).root;
    const projectDir = loadProjectDirUpwards(path.dirname(file), searchEnd);

    return projectDir && isPartOfProject(projectDir, file) ? projectDir : null;
};

const isPartOfProject = (projectDir, file) => {
    const { sketch } = readJsonFileOrDefault(path.join(projectDir, CONFIG_FILE), {});

    const canBeAnotherSketch = file.endsWith('.ino') && Boolean(sketch);

    if (!canBeAnotherSketch) {
        return true;
    }

    return path.dirname(file) === path.dirname(path.resolve(projectDir, sketch));
};

const getNewProjectDir = (sketchFile) => {
    const workspaceFolder = getWorkspaceFolder(sketchFile);
    const isFolderFree = workspaceFolder && !hasConfigFile(workspaceFolder);

    return isFolderFree ? workspaceFolder : path.dirname(sketchFile);
};

const loadProjectDirUpwards = (dir, searchEnd) => {
    if (hasConfigFile(dir)) {
        return dir;
    }

    const parentDir = path.dirname(dir);
    const isSearchEnd = dir === searchEnd || dir === parentDir;

    if (isSearchEnd) {
        return null;
    }

    return loadProjectDirUpwards(parentDir, searchEnd);
};

const loadProject = (dir) => {
    try {
        return openProject(dir);
    } catch (error) {
        showErrorOnce(error.message);
        return null;
    }
};

const openProject = (dir) => {
    try {
        return new Project(dir);
    } catch (error) {
        throw new Error(`${path.join(dir, CONFIG_FILE)}: ${error.message}`);
    }
};

const createProject = (dir, sketchFile) => {
    if (hasConfigFile(dir)) {
        throw new Error(l10n.t('{0} already exists and is not overwritten.', path.join(dir, CONFIG_FILE)));
    }

    writeJsonFile(path.join(dir, CONFIG_FILE), {
        sketch: toPortablePath(path.relative(dir, sketchFile)),
        output: 'build',
    });

    return new Project(dir);
};

const showErrorOnce = (message) => {
    if (reportedErrors.has(message)) {
        return;
    }

    reportedErrors.add(message);
    vscode.window.showErrorMessage(message);
};

module.exports = {
    CONFIG_FILE,
    initProjects,
    loadActiveProject,
    rememberActiveProject,
    requireActiveProject,
    createProjectForActiveSketch,
    createProject,
};
