'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const arduinoIde = require('./arduinoIde');
const { confirmOrCancel, requireAnswer, showNotificationProgress } = require('../common/commandFlow');
const { showQuickPickOrCancel } = require('../common/quickPick');

const { l10n } = vscode;

const IDE_WORK_FOLDERS = [
    'staging',
    'tmp',
    'cache',
    'logs',
];
const IDE_CLI_CONFIG = 'arduino-cli.yaml';

const packagesImported = new vscode.EventEmitter();


const importBoardPackages = () => {
    return importFromArduinoIde(getImportKinds().boards);
};

const importLibraries = () => {
    return importFromArduinoIde(getImportKinds().libraries);
};


const importFromArduinoIde = async (importKind) => {
    const sourceDir = await selectSourceDir(importKind);
    const targetDir = importKind.getTargetDir();
    const detail = [
        `${sourceDir} → ${targetDir}`,
        '',
        l10n.t('Existing files in the SoT folder are not overwritten, the original stays in place.'),
    ];

    await confirmOrCancel(importKind.question, detail.join('\n'), l10n.t('Import'));
    await cli.runExclusively(importKind.title, () => copyWithProgress(importKind, sourceDir, targetDir));
    packagesImported.fire(importKind.viewKey);
};

const getImportKinds = () => {
    return {
        boards: {
            getSourceDir: (ide) => ide.dataDir,
            title: l10n.t('Import board packages from Arduino IDE'),
            question: l10n.t('Import the board packages of the Arduino IDE?'),
            notFoundMessage: l10n.t('No board packages of an Arduino IDE found.'),
            hint: l10n.t('Expected: the data folder of the IDE with the subfolder "packages", e.g. Arduino15.'),
            isValidFolder: hasPackagesFolder,
            isCopied: isBoardsContent,
            getTargetDir: () => cli.getDirs().data,
            viewKey: 'core',
        },
        libraries: {
            getSourceDir: (ide) => path.join(ide.sketchbookDir, 'libraries'),
            title: l10n.t('Import libraries from Arduino IDE'),
            question: l10n.t('Import the libraries of the Arduino IDE?'),
            notFoundMessage: l10n.t('No libraries of an Arduino IDE found.'),
            hint: l10n.t('Expected: the folder "libraries" in your sketchbook.'),
            isValidFolder: hasSubfolders,
            isCopied: isLibraryContent,
            getTargetDir: () => cli.getDirs().libraries,
            viewKey: 'lib',
        },
    };
};

const selectSourceDir = async (importKind) => {
    const otherIdes = arduinoIde.loadArduinoIdes().filter((ide) => !arduinoIde.isUsingSotFolder(ide));
    const sources = [];

    for (const ide of otherIdes) {
        const sourceDir = importKind.getSourceDir(ide);

        if (importKind.isValidFolder(sourceDir)) {
            sources.push({
                label: ide.name,
                description: sourceDir,
            });
        }
    }

    if (sources.length === 0) {
        return selectMissingFolder(importKind);
    }

    const [onlySource] = sources;
    const choice = sources.length === 1 ? onlySource : await showQuickPickOrCancel(sources, importKind.title);

    return choice.description;
};

const hasPackagesFolder = (dir) => {
    return fs.existsSync(path.join(dir, 'packages'));
};

const hasSubfolders = (dir) => {
    if (!fs.existsSync(dir)) {
        return false;
    }

    return fs.readdirSync(dir, { withFileTypes: true }).some((dirEntry) => dirEntry.isDirectory());
};

const selectMissingFolder = async (importKind) => {
    await confirmOrCancel(importKind.notFoundMessage, importKind.hint, l10n.t('Choose Folder …'));

    const folders = await vscode.window.showOpenDialog({
        title: importKind.hint,
        canSelectFolders: true,
        canSelectFiles: false,
    });
    const [selectedFolder] = requireAnswer(folders);

    if (!importKind.isValidFolder(selectedFolder.fsPath)) {
        throw new Error(importKind.hint);
    }

    return selectedFolder.fsPath;
};

const copyWithProgress = (importKind, sourceDir, targetDir) => {
    return showNotificationProgress(importKind.title, () => {
        return copyFolder(sourceDir, targetDir, importKind.isCopied);
    });
};

// Toolchains on Linux and macOS contain relative symlinks (avr-gcc → avr-gcc-7.3.0), which have to stay relative.
// The execute permission of the compilers is kept by the copy.
const copyFolder = (sourceDir, targetDir, isCopied) => {
    const copyOptions = {
        recursive: true,
        force: false,
        errorOnExist: false,
        verbatimSymlinks: true,
        filter: (sourcePath) => isCopied(getRelativePath(sourceDir, sourcePath)),
    };

    return fs.promises.cp(sourceDir, targetDir, copyOptions);
};

// On Windows the copy passes long paths (\\?\C:\…) to the filter, so both sides need the same form
const getRelativePath = (sourceDir, sourcePath) => {
    return path.relative(path.toNamespacedPath(sourceDir), path.toNamespacedPath(sourcePath));
};

const isBoardsContent = (relativePath) => {
    const [topLevelName] = relativePath.split(path.sep);
    const isIdeWorkFolder = IDE_WORK_FOLDERS.includes(topLevelName);
    const isIdeCliConfig = relativePath === IDE_CLI_CONFIG;

    return !isIdeWorkFolder && !isIdeCliConfig;
};

const isLibraryContent = () => {
    return true;
};

module.exports = {
    onDidImport: packagesImported.event,
    importBoardPackages,
    importLibraries,
    copyFolder,
    isBoardsContent,
};
