'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { readExtensionJson } = require('../support/helpers');

// [case, installed board packages, installed libraries, expected: board part found, library part found]
const MENU_CASES = [
    ['both installed: both found', ['arduino:avr', 'ATTinyCore:avr'], ['Arduino_BuiltIn'], true, true],
    ['AVR Boards removed: board part missing', ['ATTinyCore:avr'], ['Arduino_BuiltIn'], false, true],
    ['standard libraries removed: library part missing', ['arduino:avr'], ['Accessory Shield'], true, false],
];


const createGroups = (ids) => {
    const items = ids.map((id) => ({ id, label: id, version: '1.0.0', update: '' }));

    return [{ key: 'installed', label: 'Installed', items }];
};

const menuFollowsInstalledPackages = () => {
    const { menus } = readExtensionJson('package.json').contributes;
    const menuEntry = menus['view/title'].find((entry) => entry.command === 'arduinoSot.installBasics');
    const viewKeys = Object.keys(src('setup/sotSetup.js').BASIC_PACKAGE_IDS);
    const usesEveryKey = viewKeys.every((viewKey) => menuEntry.when.includes(`!arduinoSot.${viewKey}.hasBasicPackage`));

    for (const [caseName, boardIds, libraryIds, hasBoards, hasLibraries] of MENU_CASES) {
        const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });

        views.core.showGroups(createGroups(boardIds));
        views.lib.showGroups(createGroups(libraryIds));

        const isBoardPartFound = state.contextKeys['arduinoSot.core.hasBasicPackage'] === hasBoards;
        const isLibraryPartFound = state.contextKeys['arduinoSot.lib.hasBasicPackage'] === hasLibraries;

        check(caseName, isBoardPartFound && isLibraryPartFound);
    }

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
    ['basic setup keeps installed versions', basicSetupKeepsInstalledVersions],
    ['failed basic setup resets the views', failedBasicSetupResetsViews],
];
