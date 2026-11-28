'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const { isNewer } = require('../common/versions');

const { l10n } = vscode;


// --all also lists the standard libraries (location "ide") and those of the board packages ("platform", hidden).
// "release" is only set for libraries with an update, a separate --updatable call is not needed.
// The mapping stays per entry: "Servo" exists e.g. as standard library and inside the ATTinyCore package.
const loadInstalledLibraries = async () => {
    const libraryList = await cli.runJson([
        'lib',
        'list',
        '--all',
    ]);
    const entries = libraryList.installed_libraries ?? [];
    const libraries = entries.map(createInstalledLibrary);

    return [
        {
            key: 'installed',
            label: l10n.t('Installed'),
            items: libraries.filter((library) => library.location === 'user'),
        },
        {
            key: 'builtin',
            label: l10n.t('Built-in'),
            items: libraries.filter((library) => library.builtin),
            collapsed: true,
            hideEmpty: true,
        },
    ];
};

const searchLibraries = async (query) => {
    const searchResult = await cli.runJson([
        'lib',
        'search',
        query,
        '--omit-releases-details',
    ]);
    const libraries = searchResult.libraries ?? [];

    return libraries.map(createFoundLibrary);
};

const createInstalledLibrary = ({ library, release }) => {
    const hasUpdate = isNewer(release?.version, library.version);

    return {
        id: library.name,
        label: library.name,
        version: library.version || '?',
        update: hasUpdate ? release.version : '',
        builtin: library.location === 'ide',
        location: library.location,
        detailLines: [
            library.sentence,
            library.author,
            library.website,
        ],
    };
};

const createFoundLibrary = (library) => {
    return {
        id: library.name,
        label: library.name,
        latest: library.latest.version,
        versions: library.available_versions ?? [],
        detailLines: [
            library.latest.sentence,
            library.latest.author,
            library.latest.website,
        ],
    };
};

// Built-in libraries stay in their own folder when they are updated
const getLibraryInstallArgs = (pkg, version) => {
    const args = [
        'lib',
        'install',
        `${pkg.id}@${version}`,
    ];

    if (pkg.builtin) {
        args.push('--install-in-builtin-dir');
    }

    return args;
};

const getLibraryUninstallArgs = (pkg) => {
    return [
        'lib',
        'uninstall',
        pkg.id,
    ];
};


const librarySource = {
    viewId: 'arduinoSot.libraries',
    key: 'lib',
    noun: l10n.t('library'),
    plural: l10n.t('libraries'),
    searchHint: l10n.t('e.g. bounce, ssd1306, neopixel'),
    updateIndexArgs: [
        'lib',
        'update-index',
    ],
    loadInstalledGroups: loadInstalledLibraries,
    searchPackages: searchLibraries,
    getInstallArgs: getLibraryInstallArgs,
    getUninstallArgs: getLibraryUninstallArgs,
};

module.exports = {
    librarySource,
};
