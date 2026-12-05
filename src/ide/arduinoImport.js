'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const { runInstallation } = require('../cli/installation');
const arduinoIde = require('./arduinoIde');
const { confirmOrCancel, requireAnswer, showNotificationProgress } = require('../common/commandFlow');
const { showQuickPickOrCancel } = require('../common/quickPick');
const { isSameFolder } = require('../common/folders');
const { createBoardsFilter, createLibrariesFilter, listSubfolders } = require('./importFilter');

const { l10n } = vscode;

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
        l10n.t('Packages that are already in the SoT folder are skipped, the original stays in place.'),
    ];

    await confirmOrCancel(importKind.question, detail.join('\n'), l10n.t('Import'));
    await copyAndReload(importKind, sourceDir);
};

const findImportsOfIde = (ide) => {
    if (arduinoIde.isUsingSotFolder(ide)) {
        return [];
    }

    const hasSourceFolder = (importKind) => canImportFrom(importKind, importKind.getSourceDir(ide));

    return Object.values(getImportKinds()).filter(hasSourceFolder);
};

// The sketchbook of the IDE can be the SoT folder itself, its libraries are then already in place
const canImportFrom = (importKind, sourceDir) => {
    return importKind.isValidFolder(sourceDir) && !isSameFolder(sourceDir, importKind.getTargetDir());
};

const importEverythingFromIde = async (ide) => {
    for (const importKind of findImportsOfIde(ide)) {
        await copyAndReload(importKind, importKind.getSourceDir(ide));
    }
};

const copyAndReload = async (importKind, sourceDir) => {
    const targetDir = importKind.getTargetDir();

    const copyPackages = () => copyWithProgress(importKind, sourceDir, targetDir);

    await runInstallation(importKind.title, copyPackages);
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
            createFilter: createBoardsFilter,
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
            createFilter: createLibrariesFilter,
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

        if (canImportFrom(importKind, sourceDir)) {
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
    return listSubfolders(dir).length > 0;
};

const selectMissingFolder = async (importKind) => {
    await confirmOrCancel(importKind.notFoundMessage, importKind.hint, l10n.t('Choose Folder …'));

    const folders = await vscode.window.showOpenDialog({
        title: importKind.hint,
        canSelectFolders: true,
        canSelectFiles: false,
    });
    const [selectedFolder] = requireAnswer(folders);

    if (!canImportFrom(importKind, selectedFolder.fsPath)) {
        throw new Error(importKind.hint);
    }

    return selectedFolder.fsPath;
};

const copyWithProgress = (importKind, sourceDir, targetDir) => {
    return showNotificationProgress(importKind.title, () => {
        return copyFolder(sourceDir, targetDir, importKind.createFilter(targetDir));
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

module.exports = {
    onDidImport: packagesImported.event,
    importBoardPackages,
    importLibraries,
    findImportsOfIde,
    importEverythingFromIde,
    copyFolder,
};
