'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const { isNewer } = require('../common/versions');

const { l10n } = vscode;

const MAX_LISTED_BOARDS = 12;


const loadInstalledBoardPackages = async () => {
    const coreList = await cli.runJson([
        'core',
        'list',
    ]);
    const platforms = coreList.platforms ?? [];

    return [
        {
            key: 'installed',
            label: l10n.t('Installed'),
            items: platforms.map(createBoardPackage),
        },
    ];
};

const searchBoardPackages = async (query) => {
    const searchResult = await cli.runJson([
        'core',
        'search',
        query,
    ]);
    const platforms = searchResult.platforms ?? [];

    return platforms.map(createBoardPackage);
};

const createBoardPackage = (platform) => {
    const releases = platform.releases ?? {};
    const release = releases[platform.installed_version] ?? releases[platform.latest_version] ?? {};
    const boardNames = (release.boards ?? []).map((board) => board.name);
    const hasUpdate = isNewer(platform.latest_version, platform.installed_version);

    return {
        id: platform.id,
        label: release.name || platform.id,
        version: platform.installed_version || '',
        update: hasUpdate ? platform.latest_version : '',
        latest: platform.latest_version,
        versions: Object.keys(releases),
        detailLines: [
            platform.id,
            platform.maintainer,
            formatBoardList(boardNames),
            platform.website,
        ],
    };
};

const formatBoardList = (boardNames) => {
    const listedBoards = boardNames.slice(0, MAX_LISTED_BOARDS).join(', ');

    if (boardNames.length <= MAX_LISTED_BOARDS) {
        return listedBoards;
    }

    return `${listedBoards} … (${l10n.t('{0} boards', boardNames.length)})`;
};

const getBoardPackageInstallArgs = (pkg, version) => {
    return [
        'core',
        'install',
        `${pkg.id}@${version}`,
    ];
};

const getBoardPackageUninstallArgs = (pkg) => {
    return [
        'core',
        'uninstall',
        pkg.id,
    ];
};

// arduino-cli leaves empty folders behind after removing a package (packages\MiniCore\hardware\avr …)
const removeEmptyPackageFolders = (pkg) => {
    const [vendor] = pkg.id.split(':');

    removeEmptyDirs(path.join(cli.getDirs().data, 'packages', vendor));
};

const removeEmptyDirs = (dir) => {
    if (!fs.existsSync(dir)) {
        return;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const subDirs = entries.filter((entry) => entry.isDirectory());

    for (const subDir of subDirs) {
        removeEmptyDirs(path.join(dir, subDir.name));
    }

    const isEmpty = fs.readdirSync(dir).length === 0;

    if (isEmpty) {
        fs.rmdirSync(dir);
    }
};


const boardSource = {
    viewId: 'arduinoSot.boards',
    key: 'core',
    noun: l10n.t('board package'),
    plural: l10n.t('board packages'),
    searchHint: l10n.t('e.g. esp32, rp2040, attiny'),
    updateIndexArgs: [
        'core',
        'update-index',
    ],
    loadInstalledGroups: loadInstalledBoardPackages,
    searchPackages: searchBoardPackages,
    getInstallArgs: getBoardPackageInstallArgs,
    getUninstallArgs: getBoardPackageUninstallArgs,
    cleanUpAfterUninstall: removeEmptyPackageFolders,
};

module.exports = {
    boardSource,
};
