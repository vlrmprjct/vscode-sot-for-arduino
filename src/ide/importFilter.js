'use strict';

const fs = require('fs');
const path = require('path');

const IDE_WORK_FOLDERS = [
    'staging',
    'tmp',
    'cache',
    'logs',
];
const IDE_CLI_CONFIG = 'arduino-cli.yaml';


// arduino-cli uses the newest of two versions side by side, the older one shows up again after an uninstall
const createBoardsFilter = (dataDir) => {
    const installedPlatforms = new Set(findInstalledPlatforms(dataDir));

    return (relativePath) => isBoardsContent(relativePath) && !installedPlatforms.has(getPlatformKey(relativePath));
};

// Missing files of another version would mix into the installed library
const createLibrariesFilter = (librariesDir) => {
    const installedLibraries = new Set(listSubfolders(librariesDir));

    return (relativePath) => !installedLibraries.has(getTopLevelName(relativePath));
};

const isBoardsContent = (relativePath) => {
    const isIdeWorkFolder = IDE_WORK_FOLDERS.includes(getTopLevelName(relativePath));
    const isIdeCliConfig = relativePath === IDE_CLI_CONFIG;

    return !isIdeWorkFolder && !isIdeCliConfig;
};

const findInstalledPlatforms = (dataDir) => {
    const packagesDir = path.join(dataDir, 'packages');

    return listSubfolders(packagesDir).flatMap((vendor) => {
        const hardwareDir = path.join(packagesDir, vendor, 'hardware');
        const hasVersion = (architecture) => listSubfolders(path.join(hardwareDir, architecture)).length > 0;

        return listSubfolders(hardwareDir).filter(hasVersion).map((architecture) => `${vendor}/${architecture}`);
    });
};

const getPlatformKey = (relativePath) => {
    const [topLevelName, vendor, kind, architecture] = relativePath.split(path.sep);
    const isPlatform = topLevelName === 'packages' && kind === 'hardware' && Boolean(architecture);

    return isPlatform ? `${vendor}/${architecture}` : undefined;
};

const getTopLevelName = (relativePath) => {
    const [topLevelName] = relativePath.split(path.sep);

    return topLevelName;
};

const listSubfolders = (dir) => {
    if (!fs.existsSync(dir)) {
        return [];
    }

    return fs.readdirSync(dir, { withFileTypes: true })
        .filter((dirEntry) => dirEntry.isDirectory())
        .map((dirEntry) => dirEntry.name);
};

module.exports = {
    createBoardsFilter,
    createLibrariesFilter,
    isBoardsContent,
    listSubfolders,
};
