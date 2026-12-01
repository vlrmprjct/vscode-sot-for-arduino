'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { runAsCommand } = require('../support/helpers');

const INSTALLED_PACKAGES = [
    {
        id: 'arduino:avr',
        label: 'Arduino AVR Boards',
        version: '1.8.8',
        update: '',
    },
    {
        id: 'esp32:esp32',
        label: 'esp32',
        version: '3.3.12',
        update: '4.0.0',
    },
    {
        id: 'rp2040:rp2040',
        label: 'RP2040',
        version: '3.9.3',
        update: '6.4.0',
    },
];


const copyPackage = (pkg) => {
    return { ...pkg };
};

// The stubbed arduino-cli installs every version except those in failingVersions
const startBoardView = async ({ failingVersions = [] } = {}) => {
    const { core: boardView } = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const installed = { packages: INSTALLED_PACKAGES.map(copyPackage) };

    state.root = 'C:\\sot';

    stub(boardView.source, 'loadInstalledGroups', async () => {
        const installedGroup = {
            key: 'installed',
            label: 'Installed',
            items: installed.packages.map(copyPackage),
        };

        return [installedGroup];
    });

    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        const [, , installTarget] = args;
        const [id, version] = installTarget.split('@');
        const isSuccessful = !failingVersions.includes(version);

        installed.packages = installed.packages.map((pkg) => {
            const isUpdated = isSuccessful && pkg.id === id;

            if (!isUpdated) {
                return pkg;
            }

            return {
                ...pkg,
                version,
                update: '',
            };
        });

        return isSuccessful;
    });

    await boardView.loadInstalledPackages();

    return boardView;
};

const describeTree = (view) => {
    return view.getChildren().map((groupItem) => {
        const packageTexts = view.getChildren(groupItem).map((item) => `${item.label} ${item.description}`);

        return `${groupItem.label}: ${packageTexts.join(', ')}`;
    });
};

const updatesHaveTheirOwnGroup = async () => {
    const boardView = await startBoardView();
    const [updatesGroup, installedGroup] = describeTree(boardView);
    const [updatesItem] = boardView.getChildren();

    const expectedUpdates = 'Updates: esp32 3.3.12 → 4.0.0, RP2040 3.9.3 → 6.4.0';

    check('"Updates" first, with the updatable packages', updatesGroup === expectedUpdates, updatesGroup);
    check('"Installed" without them', installedGroup === 'Installed: Arduino AVR Boards 1.8.8', installedGroup);
    check('"update all" belongs to the group', updatesItem.contextValue === 'updates');
};

const updatedPackageStaysVisible = async () => {
    const boardView = await startBoardView({ failingVersions: ['6.4.0'] });

    await runAsCommand(() => src('packages/packageActions.js').updateAllPackages(boardView));

    const [updatesGroup] = describeTree(boardView);
    const [updatesItem] = boardView.getChildren();
    const [, esp32Item] = boardView.getChildren(updatesItem);

    check(
        'updated package stays in "Updates" with its new version, the failed one keeps its arrow',
        updatesGroup === 'Updates: RP2040 3.9.3 → 6.4.0, esp32 updated to 4.0.0',
        updatesGroup,
    );
    check(
        'updated package has the buttons of an installed one',
        esp32Item?.contextValue === 'pkg.installed',
        esp32Item?.contextValue,
    );
    check('"update all" stays for the failed one', state.contextKeys['arduinoSot.core.hasUpdates'] === true);
};

const refreshMovesUpdatedPackages = async () => {
    const boardView = await startBoardView();

    const [esp32] = boardView.getUpdatablePackages();

    await runAsCommand(() => src('packages/packageActions.js').updatePackage(boardView, esp32));
    stub(boardView, 'loadPackages', async () => boardView.loadInstalledPackages());
    await boardView.refreshCatalog();

    const [updatesGroup, installedGroup] = describeTree(boardView);

    const expectedUpdates = 'Updates: RP2040 3.9.3 → 6.4.0';

    check('after a refresh: only open updates in "Updates"', updatesGroup === expectedUpdates, updatesGroup);
    check(
        'after a refresh: the updated package is back in "Installed"',
        installedGroup === 'Installed: Arduino AVR Boards 1.8.8, esp32 4.0.0',
        installedGroup,
    );
};

module.exports = [
    ['updates have their own group', updatesHaveTheirOwnGroup],
    ['an updated package stays visible', updatedPackageStaysVisible],
    ['a refresh moves updated packages to "Installed"', refreshMovesUpdatedPackages],
];
