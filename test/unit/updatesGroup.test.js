'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createTempDir, runAsCommand } = require('../support/helpers');

const INSTALLED_PACKAGES = [
    { id: 'arduino:avr', label: 'Arduino AVR Boards', version: '1.8.8', update: '' },
    { id: 'esp32:esp32', label: 'esp32', version: '3.3.12', update: '4.0.0' },
    { id: 'rp2040:rp2040', label: 'RP2040', version: '3.9.3', update: '6.4.0' },
    { id: 'teensy:avr', label: 'Teensy', version: '1.59.0', update: '1.60.0' },
];


const startBoardView = async ({ failingVersions = [] } = {}) => {
    const { core: boardView } = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const installed = { packages: INSTALLED_PACKAGES.map((pkg) => ({ ...pkg })) };
    const calls = { installs: [], listReads: 0 };

    state.root = createTempDir('sot-root-');

    stub(boardView.source, 'loadInstalledGroups', async () => {
        calls.listReads += 1;
        return [{ key: 'installed', label: 'Installed', items: installed.packages.map((pkg) => ({ ...pkg })) }];
    });
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        const [, , installTarget] = args;
        const [id, version] = installTarget.split('@');
        const isSuccessful = !failingVersions.includes(version);
        const updatePackage = (pkg) => {
            const isUpdated = isSuccessful && pkg.id === id;

            return isUpdated ? { ...pkg, version, update: '' } : pkg;
        };

        calls.installs.push(installTarget);
        installed.packages = installed.packages.map(updatePackage);

        return isSuccessful;
    });

    await boardView.loadInstalledPackages();
    calls.listReads = 0;

    return { boardView, calls };
};

const describeTree = (view) => {
    return view.getChildren().map((groupItem) => {
        const packageTexts = view.getChildren(groupItem).map((item) => `${item.label} ${item.description}`);

        return `${groupItem.label}: ${packageTexts.join(', ')}`;
    });
};

const updateAllStopsOnFailure = async () => {
    const { boardView, calls } = await startBoardView({ failingVersions: ['6.4.0'] });
    const [updatesBefore, installedBefore] = describeTree(boardView);
    const allUpdates = 'Updates: esp32 3.3.12 → 4.0.0, RP2040 3.9.3 → 6.4.0, Teensy 1.59.0 → 1.60.0';

    check('"Updates" first, with the updatable packages', updatesBefore === allUpdates, updatesBefore);
    check('"Installed" without them', installedBefore === 'Installed: Arduino AVR Boards 1.8.8', installedBefore);

    await runAsCommand(() => src('packages/packageActions.js').updateAllPackages(boardView));

    const [updatesAfter] = describeTree(boardView);
    const [updatesItem] = boardView.getChildren();
    const esp32Item = boardView.getChildren(updatesItem).find((item) => item.label === 'esp32');
    const installs = calls.installs.join();

    check('stops after the failing update', installs === 'esp32:esp32@4.0.0,rp2040:rp2040@6.4.0', installs);
    check('installed packages read once at the end, not after every update', calls.listReads === 1, calls.listReads);
    check('no spinner left', boardView.busyTextByKey.size === 0);
    check('updated package stays in "Updates"', updatesAfter.endsWith('esp32 updated to 4.0.0'), updatesAfter);
    check('updated package has the buttons of an installed one', esp32Item?.contextValue === 'pkg.installed');
    check('"update all" stays for the open ones', state.contextKeys['arduinoSot.core.hasUpdates'] === true);
};

const refreshMovesUpdatedPackages = async () => {
    const { boardView } = await startBoardView();
    const [esp32] = boardView.getUpdatablePackages();

    await runAsCommand(() => src('packages/packageActions.js').updatePackage(boardView, esp32));
    stub(boardView, 'loadPackages', async () => boardView.loadInstalledPackages());
    await boardView.refreshCatalog();

    const [updatesGroup, installedGroup] = describeTree(boardView);

    const isOnlyOpenInUpdates = updatesGroup === 'Updates: RP2040 3.9.3 → 6.4.0, Teensy 1.59.0 → 1.60.0';
    const isUpdatedInInstalled = installedGroup === 'Installed: Arduino AVR Boards 1.8.8, esp32 4.0.0';

    check('after a refresh: only open updates in "Updates"', isOnlyOpenInUpdates, updatesGroup);
    check('after a refresh: the updated package is in "Installed"', isUpdatedInInstalled, installedGroup);
};

// The same library can be installed by the user and come with the IDE, both copies can have an update
const sameLibraryInstalledAndBuiltin = async () => {
    const { lib: libraryView } = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const userServo = { id: 'Servo', label: 'Servo', version: '1.3.0', update: '1.3.1', location: 'user' };
    const builtinServo = { ...userServo, builtin: true, location: 'ide' };

    state.root = createTempDir('sot-root-');

    stub(libraryView.source, 'loadInstalledGroups', async () => {
        return [
            { key: 'installed', label: 'Installed', items: [{ ...userServo }] },
            { key: 'builtin', label: 'Built-in', items: [{ ...builtinServo }] },
        ];
    });

    await libraryView.loadInstalledPackages();

    const [updatesGroup] = libraryView.getChildren();
    const updateItems = libraryView.getChildren(updatesGroup);
    const itemIds = updateItems.map((item) => item.id);
    const hasUniqueIds = new Set(itemIds).size === itemIds.length;

    check('both copies in "Updates"', updateItems.length === 2, itemIds.join());
    check('tree item ids are unique', hasUniqueIds, itemIds.join());

    const [, builtinPackage] = libraryView.getUpdatablePackages();

    libraryView.setBusy(builtinPackage, 'updating …');

    const spinningItems = libraryView.getChildren(updatesGroup).filter((item) => item.description === 'updating …');
    const spinningLocations = spinningItems.map((item) => item.pkg.location);

    check('spinner only on the copy being updated', spinningLocations.join() === 'ide', spinningLocations.join());
};

module.exports = [
    ['update all stops on failure', updateAllStopsOnFailure],
    ['a refresh moves updated packages to "Installed"', refreshMovesUpdatedPackages],
    ['same library installed and built-in', sameLibraryInstalledAndBuiltin],
];
