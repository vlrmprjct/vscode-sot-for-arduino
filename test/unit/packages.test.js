'use strict';

const childProcess = require('child_process');
const { state, stub, check, src, createContext, restartExtension } = require('../support/toolkit');
const { createTempDir, runAsCommand } = require('../support/helpers');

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


// Registering loads the shown views at once. With a SoT folder set the real setup would create the folder
// and download arduino-cli (it did on the CI runner), so the setup is stubbed before.
const registerViewsWithoutSetup = () => {
    state.root = createTempDir('sot-root-');
    stub(src('setup/sotSetup.js'), 'trySetup', async () => true);

    return src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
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
    const firstRoot = createTempDir('sot-first-');
    const secondRoot = createTempDir('sot-second-');

    state.root = firstRoot;
    stub(src('setup/sotSetup.js'), 'trySetup', async () => true);
    stub(boardView, 'isCatalogUpToDate', () => true);
    stub(boardView.source, 'loadInstalledGroups', async () => {
        const { root: rootAtStart } = state;
        const installedGroup = { key: 'installed', label: rootAtStart, items: [] };

        loadedRoots.push(rootAtStart);
        state.root = secondRoot;
        startSignals.shift()?.();
        await firstLoadReleased;

        return [installedGroup];
    });

    const firstLoad = boardView.loadPackages();

    await firstLoadStarted;

    const secondLoad = boardView.loadPackages();

    releaseSignals.shift()();
    await Promise.all([firstLoad, secondLoad]);

    const [shownGroup] = boardView.groups ?? [];
    const shownLabel = shownGroup?.label;
    const loadedText = loadedRoots.join();

    check('folder changed while loading: only the new folder is shown', shownLabel === secondRoot, shownLabel);
    check('folder changed: new folder loads next', loadedText === `${firstRoot},${secondRoot}`, loadedText);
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

// Every arduino-cli query waits for the background task: reading the list inside the catalog update would wait
// for itself. So the list is read through the real cli.js, only execFile is replaced.
const catalogUpdateDoesNotWaitForItself = async () => {
    stub(childProcess, 'execFile', (file, args, options, callback) => {
        const isJsonQuery = args.includes('json');

        callback(null, { stdout: isJsonQuery ? '{}' : '' });
    });
    // cli.js keeps the execFile it found when loaded, the test runner loads it before the test
    restartExtension();

    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const { core: boardView } = views;

    await Promise.all(Object.values(views).map((view) => view.runningLoad));
    state.root = createTempDir('sot-root-');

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
        { id: 'arduino:avr', label: 'Arduino AVR Boards', version: avrVersion, update: '' },
        { id: 'ATTinyCore:avr', label: 'ATTinyCore', version: '1.5.2', update: '' },
    ];

    return [{ key: 'installed', label: 'Installed', items: installedPackages }];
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
            releases: { '2.1.2': { name: 'M5Stack', boards: [{ name: 'M5Core' }] } },
        },
        {
            id: 'arduino:esp32',
            maintainer: 'Arduino',
            latest_version: '2.0.18-arduino.5',
            releases: { '2.0.18-arduino.5': { name: 'Arduino ESP32 Boards', boards: [{ name: 'Nano ESP32' }] } },
        },
        {
            id: 'esp32:esp32',
            maintainer: 'Espressif Systems',
            latest_version: '3.0.7',
            releases: { '3.0.7': { name: 'esp32', boards: [{ name: 'ESP32 Dev Module' }] } },
        },
    ],
};

const searchPackages = async () => {
    const { core: boardView } = registerViewsWithoutSetup();

    stub(boardView.source, 'loadInstalledGroups', async () => {
        const installedEsp32 = { id: 'esp32:esp32', label: 'esp32', version: '2.0.17' };

        return [{ key: 'installed', label: 'Installed', items: [installedEsp32] }];
    });

    stub(src('cli/cli.js'), 'runJson', async () => ESP32_SEARCH_RESULT);

    await boardView.loadInstalledPackages();
    state.answers.push('esp32');
    await boardView.showSearch();

    const [searchGroup] = boardView.getChildren();
    const hitItems = boardView.getChildren(searchGroup);
    const hitLabels = hitItems.map((item) => item.label).join();
    const [espressifItem] = hitItems;

    check('ranking: exact name first, then by name', hitLabels === 'esp32,Arduino ESP32 Boards,M5Stack', hitLabels);
    check(
        'search hit shows the installed version and the update',
        espressifItem.description === '2.0.17 → 3.0.7' && espressifItem.contextValue === 'pkg.updatable',
        `${espressifItem.description} ${espressifItem.contextValue}`,
    );
};

// "servo" answers only when released, every other search at once
const searchOvertaken = async () => {
    const { lib: libraryView } = registerViewsWithoutSetup();
    const slowSearch = {
        onStart: () => { },
        release: () => { },
    };
    const startSlowSearch = (query) => {
        const searchStarted = new Promise((resolve) => {
            slowSearch.onStart = resolve;
        });

        state.answers.push(query);

        return {
            searchDone: libraryView.showSearch(),
            searchStarted,
        };
    };

    stub(libraryView.source, 'loadInstalledGroups', async () => [{ key: 'installed', label: 'Installed', items: [] }]);
    stub(libraryView.source, 'searchPackages', async (query) => {
        const searchHit = { id: query, label: query, latest: '1.0.0' };

        if (query === 'servo') {
            await new Promise((resolve) => {
                slowSearch.release = resolve;
                slowSearch.onStart();
            });
        }

        return [searchHit];
    });

    const getShownHits = () => {
        const [searchGroup] = libraryView.getChildren();
        const isSearchShown = searchGroup?.key === 'search';
        const hitItems = isSearchShown ? libraryView.getChildren(searchGroup) : [];

        return hitItems.map((item) => item.label).join();
    };

    await libraryView.loadInstalledPackages();

    const overtakenSearch = startSlowSearch('servo');

    await overtakenSearch.searchStarted;
    state.answers.push('bounce');
    await libraryView.showSearch();
    slowSearch.release();
    await overtakenSearch.searchDone;

    check('older search answers last: the newer one stays', getShownHits() === 'bounce', getShownHits());

    const clearedSearch = startSlowSearch('servo');

    await clearedSearch.searchStarted;
    libraryView.clearSearch();
    slowSearch.release();
    await clearedSearch.searchDone;

    check('search cleared while running: stays cleared', getShownHits() === '', getShownHits());
};

// "Update All" can come from the command palette before the view was ever shown
const updateAllBeforeTheListLoaded = async () => {
    const { core: boardView } = registerViewsWithoutSetup();
    const esp32 = { id: 'esp32:esp32', label: 'esp32', version: '3.3.12', update: '4.0.0' };
    const installedGroup = { key: 'installed', label: 'Installed', items: [esp32] };

    stub(src('setup/sotSetup.js'), 'trySetup', async () => true);
    stub(boardView, 'isCatalogUpToDate', () => true);
    stub(boardView.source, 'loadInstalledGroups', async () => [installedGroup]);
    state.answers.push('Cancel');

    await runAsCommand(() => src('packages/packageActions.js').updateAllPackages(boardView));

    const said = state.said.join(' | ');

    check('list not loaded yet: loaded first, the update is offered', said.includes('Update 1'), said);
    check('list not loaded yet: not "up to date"', !said.includes('up to date'), said);
};

// Without a list VS Code shows the welcome text, "Loading …" must not stay after a failed load
const failedLoadIsShown = async () => {
    const { core: boardView } = registerViewsWithoutSetup();
    const contextKey = 'arduinoSot.core.isNotLoaded';
    const answers = [
        () => Promise.reject(new Error('arduino-cli is busy')),
        () => Promise.resolve([{ key: 'installed', label: 'Installed', items: [] }]),
    ];

    stub(src('setup/sotSetup.js'), 'trySetup', async () => true);
    stub(boardView, 'isCatalogUpToDate', () => true);
    stub(boardView.source, 'loadInstalledGroups', () => answers.shift()());

    await boardView.loadPackages();

    check('failed load: "could not be loaded" instead of "Loading"', state.contextKeys[contextKey] === true);

    await boardView.loadPackages();

    check('loaded: the list again', state.contextKeys[contextKey] === false);
};

// The menus follow the context keys: after a folder change they must not show the state of the old folder
const contextKeysOnFolderChange = async () => {
    const { core: boardView } = registerViewsWithoutSetup();
    const avrWithUpdate = { id: 'arduino:avr', label: 'Arduino AVR Boards', version: '1.8.6', update: '1.8.7' };
    const installedGroup = { key: 'installed', label: 'Installed', items: [avrWithUpdate] };

    stub(boardView.source, 'loadInstalledGroups', async () => [installedGroup]);
    stub(boardView, 'loadPackages', async () => { });
    await boardView.loadInstalledPackages();

    const formatMenuKeys = () => {
        const { contextKeys } = state;

        return `${contextKeys['arduinoSot.core.hasUpdates']},${contextKeys['arduinoSot.core.hasBasicPackage']}`;
    };
    const keysBefore = formatMenuKeys();

    boardView.resetView();

    const keysAfter = formatMenuKeys();

    check('old folder: update and basic package known', keysBefore === 'true,true', keysBefore);
    check('folder changed: no state of the old folder', keysAfter === 'false,false', keysAfter);
};

module.exports = [
    ['context keys on a folder change', contextKeysOnFolderChange],
    ['"Update All" before the list loaded', updateAllBeforeTheListLoaded],
    ['failed load is shown', failedLoadIsShown],
    ['search overtaken by a newer one', searchOvertaken],
    ['SoT folder changed while the packages load', folderChangeWhileLoading],
    ['search board packages', searchPackages],
    ['catalog date after the update', catalogDateAfterUpdate],
    ['catalog update does not wait for itself', catalogUpdateDoesNotWaitForItself],
    ['board names follow package changes', boardNamesFollowPackages],
    ['version comparison', versionComparison],
];
