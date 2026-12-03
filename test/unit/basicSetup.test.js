'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { readExtensionJson } = require('../support/helpers');

// Names and versions from "arduino-cli core list" and "lib list --all" of a real SoT folder
const BOARD_GROUPS = [
    {
        key: 'installed',
        label: 'Installed',
        items: [
            {
                id: 'arduino:avr',
                label: 'Arduino AVR Boards',
                version: '1.8.8',
                update: '',
            },
            {
                id: 'ATTinyCore:avr',
                label: 'ATTinyCore',
                version: '1.5.2',
                update: '',
            },
        ],
    },
];
const LIBRARY_GROUPS = [
    {
        key: 'installed',
        label: 'Installed',
        items: [
            {
                id: 'Accessory Shield',
                label: 'Accessory Shield',
                version: '1.5.2',
                update: '',
            },
        ],
    },
    {
        key: 'builtin',
        label: 'Built-in',
        items: [
            {
                id: 'Arduino_BuiltIn',
                label: 'Arduino_BuiltIn',
                version: '1.0.0',
                update: '',
            },
        ],
    },
];


const copyGroups = (groups) => {
    return JSON.parse(JSON.stringify(groups));
};

const removePackage = (groups, id) => {
    const remainingGroups = copyGroups(groups);

    for (const group of remainingGroups) {
        group.items = group.items.filter((pkg) => pkg.id !== id);
    }

    return remainingGroups;
};

const showInstalledPackages = ({ boardGroups, libraryGroups }) => {
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });

    views.core.showGroups(copyGroups(boardGroups));
    views.lib.showGroups(copyGroups(libraryGroups));

    return {
        hasBoards: state.contextKeys['arduinoSot.core.hasBasicPackage'],
        hasLibraries: state.contextKeys['arduinoSot.lib.hasBasicPackage'],
    };
};

const menuFollowsInstalledPackages = () => {
    const complete = showInstalledPackages({
        boardGroups: BOARD_GROUPS,
        libraryGroups: LIBRARY_GROUPS,
    });
    const withoutAvr = showInstalledPackages({
        boardGroups: removePackage(BOARD_GROUPS, 'arduino:avr'),
        libraryGroups: LIBRARY_GROUPS,
    });
    const withoutStandardLibraries = showInstalledPackages({
        boardGroups: BOARD_GROUPS,
        libraryGroups: removePackage(LIBRARY_GROUPS, 'Arduino_BuiltIn'),
    });

    check('AVR Boards and standard libraries installed: both found', complete.hasBoards && complete.hasLibraries);
    check('AVR Boards removed: board part missing', !withoutAvr.hasBoards && withoutAvr.hasLibraries);
    check(
        'standard libraries removed: library part missing',
        withoutStandardLibraries.hasBoards && !withoutStandardLibraries.hasLibraries,
    );
};

const menuConditionUsesTheKeys = () => {
    const { menus } = readExtensionJson('package.json').contributes;
    const menuEntry = menus['view/title'].find((entry) => entry.command === 'arduinoSot.installBasics');
    const viewKeys = Object.keys(src('setup/sotSetup.js').BASIC_PACKAGE_IDS);
    const usesEveryKey = viewKeys.every((viewKey) => menuEntry.when.includes(`!arduinoSot.${viewKey}.hasBasicPackage`));

    check('menu entry only while a basic package is missing', usesEveryKey, menuEntry.when);
};

const basicSetupKeepsInstalledVersions = async () => {
    const sotSetup = src('setup/sotSetup.js');
    const installations = [];

    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        installations.push(args.join(' '));
        return true;
    });

    await sotSetup.installBasicPackages();

    const expectedInstallations = [
        'core install arduino:avr --no-overwrite',
        'lib install Arduino_BuiltIn --install-in-builtin-dir --no-overwrite',
    ];

    check(
        'basic setup: only missing parts, installed versions stay',
        installations.join() === expectedInstallations.join(),
        installations.join(' | '),
    );
};

const failedBasicSetupResetsViews = async () => {
    const sotSetup = src('setup/sotSetup.js');
    const setupEvents = [];

    stub(src('cli/cli.js'), 'runWithProgress', async () => false);
    sotSetup.onDidSetup(() => setupEvents.push('setup done'));

    const message = await sotSetup.installBasicPackages().catch((error) => error.message);

    check('failed basic setup: error shown', Boolean(message), String(message));
    check('failed basic setup: views are reset anyway', setupEvents.length === 1, setupEvents.join());
};

module.exports = [
    ['basic setup menu follows the installed packages', menuFollowsInstalledPackages],
    ['basic setup menu condition', menuConditionUsesTheKeys],
    ['basic setup keeps installed versions', basicSetupKeepsInstalledVersions],
    ['failed basic setup resets the views', failedBasicSetupResetsViews],
];
