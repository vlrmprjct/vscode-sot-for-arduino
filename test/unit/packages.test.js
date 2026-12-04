'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { runAsCommand } = require('../support/helpers');

const VERSION_CASES = [
    ['2.71.0', '2.71', false],
    ['1.3.0', '1.3.0', false],
    ['4.0.0', '3.3.12', true],
    ['1.10', '1.9', true],
    ['1.9', '1.10', false],
    ['2.0.18-arduino.5', '2.0.18', true],
    ['2.0.18-arduino.17', '2.0.18-arduino.5', true],
    ['1.0.0', '1.0.0-rc1', true],
    ['1.0.0-rc2', '1.0.0-rc1', true],
    ['1.0.0-rc10', '1.0.0-rc9', true],
    ['1.0.0-rc9', '1.0.0-rc10', false],
    ['1.0.0-rc1', '1.0.0-beta2', true],
    ['1.0.0-beta', '1.0.0', false],
    ['1.0.1-rc1', '1.0.0', true],
    ['7.4.3', '?', false],
    ['', '1.0', false],
];


const copyPackage = (pkg) => {
    return { ...pkg };
};

const folderChangeWhileLoading = async () => {
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;
    const loadedRoots = [];
    const startSignals = [];
    const releaseSignals = [];
    const firstLoadStarted = new Promise((resolve) => {
        startSignals.push(resolve);
    });
    const firstLoadReleased = new Promise((resolve) => {
        releaseSignals.push(resolve);
    });

    state.root = 'C:\\first-sot';
    stub(src('setup/sotSetup.js'), 'trySetup', async () => true);
    stub(boardView, 'isCatalogUpToDate', () => true);
    stub(boardView.source, 'loadInstalledGroups', async () => {
        const { root: rootAtStart } = state;
        const installedGroup = {
            key: 'installed',
            label: rootAtStart,
            items: [],
        };

        loadedRoots.push(rootAtStart);
        state.root = 'C:\\second-sot';
        startSignals.shift()?.();
        await firstLoadReleased;

        return [installedGroup];
    });

    const firstLoad = boardView.loadPackages();

    await firstLoadStarted;

    const secondLoad = boardView.loadPackages();

    releaseSignals.shift()();
    await Promise.all([
        firstLoad,
        secondLoad,
    ]);

    const [shownGroup] = boardView.groups ?? [];
    const shownLabel = shownGroup?.label;
    const loadedText = loadedRoots.join();

    check('folder changed while loading: only the new folder is shown', shownLabel === 'C:\\second-sot', shownLabel);
    check('folder changed while loading: the new folder loads afterwards', loadedText === 'C:\\first-sot,C:\\second-sot', loadedText);
};

const updateAllStopsOnFailure = async () => {
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;
    const packageIds = [
        'a',
        'b',
        'c',
    ];
    const packages = packageIds.map((id) => {
        return {
            id,
            label: id,
            version: '1.0',
            update: '2.0',
        };
    });
    const installCalls = [];
    const listReads = { count: 0 };

    stub(boardView.source, 'loadInstalledGroups', async () => {
        listReads.count += 1;

        const installedGroup = {
            key: 'installed',
            label: 'Installed',
            items: packages.map(copyPackage),
        };

        return [installedGroup];
    });

    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        installCalls.push(args[2]);

        const isSecondCall = installCalls.length === 2;

        return !isSecondCall;
    });

    await boardView.loadInstalledPackages();
    listReads.count = 0;
    await runAsCommand(() => src('packages/packageActions.js').updateAllPackages(boardView));

    const isFailureShown = state.said.some((message) => message.startsWith('ERROR Arduino: Update b failed'));

    check('stops after the failing second update', installCalls.join() === 'a@2.0,b@2.0', installCalls.join());
    check('failure shown as message', isFailureShown, state.said.join(' | '));
    check('no spinner left', boardView.busyTextById.size === 0);
    check('installed packages read once at the end, not after every update', listReads.count === 1, listReads.count);
};

const catalogDateAfterUpdate = async () => {
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;
    const cli = src('cli/cli.js');
    const getCatalogDate = () => boardView.globalStorage.get(boardView.catalogDateKey);

    await Promise.all(Object.values(views).map((view) => view.runningLoad));
    await boardView.globalStorage.update(boardView.catalogDateKey, 0);

    stub(boardView.source, 'loadInstalledGroups', async () => []);
    stub(cli, 'runCommand', async () => '');
    stub(src('cli/cliLock.js'), 'runInBackground', async () => { });
    await boardView.updateCatalog();

    check('skipped catalog update: tried again next time', getCatalogDate() === 0);

    stub(src('cli/cliLock.js'), 'runInBackground', (taskName, task) => task());
    await boardView.updateCatalog();

    check('finished catalog update: date saved', getCatalogDate() > 0);
};

const catalogUpdateDoesNotWaitForItself = async () => {
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;
    const cli = src('cli/cli.js');

    await Promise.all(Object.values(views).map((view) => view.runningLoad));

    stub(boardView.source, 'loadInstalledGroups', async () => []);
    stub(cli, 'runCommand', async () => '');

    const timeLimit = new Promise((resolve) => setTimeout(() => resolve('timeout'), 1000));
    const result = await Promise.race([
        boardView.updateCatalog().then(() => 'done'),
        timeLimit,
    ]);

    check('catalog update in the background ends', result === 'done', result);
};

// Versions from "arduino-cli core list" of a real SoT folder
const createInstalledBoardGroups = (avrVersion) => {
    const installedPackages = [
        {
            id: 'arduino:avr',
            label: 'Arduino AVR Boards',
            version: avrVersion,
            update: '',
        },
        {
            id: 'ATTinyCore:avr',
            label: 'ATTinyCore',
            version: '1.5.2',
            update: '',
        },
    ];

    return [
        {
            key: 'installed',
            label: 'Installed',
            items: installedPackages,
        },
    ];
};

const boardNamesFollowPackages = async () => {
    const boardsChanged = { count: 0 };
    const installed = { avrVersion: '1.8.6' };
    const notifyBoardsChanged = () => {
        boardsChanged.count += 1;
    };
    const views = src('packages/packageViews.js').registerPackageViews(createContext(), notifyBoardsChanged);
    const { core: boardView } = views;

    await Promise.all(Object.values(views).map((view) => view.runningLoad));
    stub(boardView.source, 'loadInstalledGroups', async () => createInstalledBoardGroups(installed.avrVersion));
    stub(src('cli/cliLock.js'), 'runInBackground', async () => { });

    boardsChanged.count = 0;
    await boardView.reloadInstalledPackages();

    check('installed packages read for the first time (import): board names reloaded', boardsChanged.count === 1);

    await boardView.updateCatalog();

    check(
        'catalog update without a change of the installed packages: board names not read again',
        boardsChanged.count === 1,
        boardsChanged.count,
    );

    installed.avrVersion = '1.8.8';
    await boardView.reloadInstalledPackages();

    check('installed package updated: board names reloaded', boardsChanged.count === 2, boardsChanged.count);
};

const versionComparison = () => {
    const { isNewer } = src('common/versions.js');

    for (const [candidate, installed, expected] of VERSION_CASES) {
        check(`isNewer(${candidate || '""'}, ${installed}) = ${expected}`, isNewer(candidate, installed) === expected);
    }
};

// Shortened answer of "arduino-cli core search esp32 --format json" (1.x)
const ESP32_SEARCH_RESULT = {
    platforms: [
        {
            id: 'm5stack:esp32',
            maintainer: 'M5Stack',
            latest_version: '2.1.2',
            releases: {
                '2.1.2': {
                    name: 'M5Stack',
                    boards: [{ name: 'M5Core' }],
                },
            },
        },
        {
            id: 'arduino:esp32',
            maintainer: 'Arduino',
            latest_version: '2.0.18-arduino.5',
            releases: {
                '2.0.18-arduino.5': {
                    name: 'Arduino ESP32 Boards',
                    boards: [{ name: 'Nano ESP32' }],
                },
            },
        },
        {
            id: 'esp32:esp32',
            maintainer: 'Espressif Systems',
            website: 'https://github.com/espressif/arduino-esp32',
            latest_version: '3.0.7',
            releases: {
                '3.0.7': {
                    name: 'esp32',
                    boards: [{ name: 'ESP32 Dev Module' }],
                },
            },
        },
    ],
};

const searchPackages = async () => {
    state.root = 'C:\\sot';

    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;

    stub(boardView.source, 'loadInstalledGroups', async () => {
        const installedEsp32 = {
            id: 'esp32:esp32',
            label: 'esp32',
            version: '2.0.17',
        };

        return [{
            key: 'installed',
            label: 'Installed',
            items: [installedEsp32],
        }];
    });

    stub(src('cli/cli.js'), 'runJson', async () => ESP32_SEARCH_RESULT);

    await boardView.loadInstalledPackages();
    state.answers.push('esp32');
    await boardView.showSearch();

    const [searchGroup] = boardView.getChildren();
    const hitItems = boardView.getChildren(searchGroup);
    const hitLabels = hitItems.map((item) => item.label).join();
    const [espressifItem] = hitItems;

    check(
        'ranking: exact name first, then by name',
        hitLabels === 'esp32,Arduino ESP32 Boards,M5Stack',
        hitLabels,
    );
    check(
        'search hit shows the installed version and the update',
        espressifItem.description === '2.0.17 → 3.0.7' && espressifItem.contextValue === 'pkg.updatable',
        `${espressifItem.description} ${espressifItem.contextValue}`,
    );
    check(
        'tooltip from the catalog: maintainer, boards and website as link',
        espressifItem.tooltip.value.includes('[https://github.com/espressif/arduino-esp32]'),
        espressifItem.tooltip.value,
    );
};

const failedVersionSearchIsShown = async () => {
    const { core: boardView } = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const installedPackage = {
        id: 'test:avr',
        label: 'Test',
        version: '1.0',
    };

    stub(boardView.source, 'searchPackages', async () => {
        throw new Error('catalog not readable');
    });

    await runAsCommand(() => src('packages/packageActions.js').selectPackageVersion(boardView, installedPackage));

    check(
        'failed catalog search: the error, not "installed manually"',
        state.said.join() === 'ERROR Arduino: catalog not readable',
        state.said.join(' | '),
    );
};

module.exports = [
    ['SoT folder changed while the packages load', folderChangeWhileLoading],
    ['update all stops on failure', updateAllStopsOnFailure],
    ['failed version search is shown', failedVersionSearchIsShown],
    ['search board packages', searchPackages],
    ['catalog date after the update', catalogDateAfterUpdate],
    ['catalog update does not wait for itself', catalogUpdateDoesNotWaitForItself],
    ['board names follow package changes', boardNamesFollowPackages],
    ['version comparison', versionComparison],
];
