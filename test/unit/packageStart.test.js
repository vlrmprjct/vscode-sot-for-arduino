'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');

const HOUR_MILLISECONDS = 60 * 60 * 1000;
const BOARDS_VIEW_ID = 'arduinoSot.boards';
const LIBRARIES_VIEW_ID = 'arduinoSot.libraries';
const FIRST_LOAD_CALLS = 'setup,core list,board listall';
const CACHED_GROUPS = [
    {
        key: 'installed',
        label: 'Installed',
        items: [
            {
                id: 'ATTinyCore:avr',
                label: 'ATTinyCore',
                version: '1.5.2',
                update: '',
            },
            {
                id: 'esp32:esp32',
                label: 'esp32',
                version: '3.3.12',
                update: '4.0.0',
            },
        ],
    },
];


const copyGroups = () => {
    return JSON.parse(JSON.stringify(CACHED_GROUPS));
};

const startBoardView = ({ hasCache, catalogAgeHours, isHidden = false }) => {
    const context = createContext();
    const cliCalls = [];
    const updateChecks = [];
    const stoppedTimers = [];

    state.root = 'C:\\sot';
    state.hiddenTreeViews.push(LIBRARIES_VIEW_ID);

    if (isHidden) {
        state.hiddenTreeViews.push(BOARDS_VIEW_ID);
    }

    if (hasCache) {
        context.globalState.update('cache.core', {
            root: state.root,
            groups: CACHED_GROUPS,
        });
    }

    context.globalState.update('indexed.core', Date.now() - catalogAgeHours * HOUR_MILLISECONDS);

    stub(global, 'setInterval', (callback) => {
        updateChecks.push(callback);
        return `timer ${updateChecks.length}`;
    });
    stub(global, 'clearInterval', (timer) => stoppedTimers.push(timer));
    stub(src('setup/sotSetup.js'), 'trySetup', async () => {
        cliCalls.push('setup');
        return true;
    });
    stub(src('packages/boardSource.js').boardSource, 'loadInstalledGroups', async () => {
        cliCalls.push('core list');
        return copyGroups();
    });
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        cliCalls.push(args.join(' '));
        return '';
    });

    const notifyBoardsChanged = () => {
        cliCalls.push('board listall');
    };
    const { core: boardView } = src('packages/packageViews.js').registerPackageViews(context, notifyBoardsChanged);
    const [checkForUpdates] = updateChecks;

    return {
        boardView,
        context,
        cliCalls,
        checkForUpdates,
        stoppedTimers,
    };
};

const waitForLoad = (boardView) => {
    return boardView.runningLoad ?? Promise.resolve();
};

const startsFromCache = async () => {
    const { boardView, cliCalls } = startBoardView({
        hasCache: true,
        catalogAgeHours: 30,
    });

    await waitForLoad(boardView);

    const shownLabels = boardView.getAllPackages().map((pkg) => pkg.label).join();
    const { badge } = state.treeViews[BOARDS_VIEW_ID];

    check('visible view with a cache: list shown at once', shownLabels === 'esp32,ATTinyCore', shownLabels);
    check('update badge from the cache', badge?.value === 1, badge);
    check('no arduino-cli call at the start, even with an old catalog', cliCalls.length === 0, cliCalls.join());
};

const loadsWithoutCache = async () => {
    const { boardView, cliCalls } = startBoardView({
        hasCache: false,
        catalogAgeHours: 1,
    });

    await waitForLoad(boardView);

    check('first start, visible view: loads at once', cliCalls.join() === FIRST_LOAD_CALLS, cliCalls.join());
};

const loadsWhenShownEmpty = async () => {
    const { boardView, cliCalls } = startBoardView({
        hasCache: false,
        catalogAgeHours: 1,
        isHidden: true,
    });
    const treeView = state.treeViews[BOARDS_VIEW_ID];

    check('first start, hidden view: nothing loaded', cliCalls.length === 0, cliCalls.join());

    treeView.setVisible(true);
    await waitForLoad(boardView);

    check('shown for the first time: loads', cliCalls.join() === FIRST_LOAD_CALLS, cliCalls.join());

    treeView.setVisible(false);
    treeView.setVisible(true);
    await waitForLoad(boardView);

    check('shown again with a list: no new load', cliCalls.join() === FIRST_LOAD_CALLS, cliCalls.join());
};

const checksForUpdatesLater = async () => {
    const { cliCalls, checkForUpdates } = startBoardView({
        hasCache: true,
        catalogAgeHours: 30,
    });

    await checkForUpdates();

    const expectedCalls = 'core update-index,core list';

    check('catalog older than a day: update in the background', cliCalls.join() === expectedCalls, cliCalls.join());

    cliCalls.length = 0;
    await checkForUpdates();

    check('right after the update: next check does nothing', cliCalls.length === 0, cliCalls.join());
};

const firstLoadWithOldCatalog = async () => {
    const { boardView, cliCalls } = startBoardView({
        hasCache: false,
        catalogAgeHours: 30,
    });

    await waitForLoad(boardView);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const expectedCalls = `${FIRST_LOAD_CALLS},core update-index,core list`;

    check(
        'first start with an old catalog: board names read once, before the catalog update',
        cliCalls.join() === expectedCalls,
        cliCalls.join(),
    );
};

const updateCheckWithoutListAsksNothing = async () => {
    const { cliCalls, checkForUpdates } = startBoardView({
        hasCache: false,
        catalogAgeHours: 30,
        isHidden: true,
    });

    await checkForUpdates();

    check('no list yet: no setup dialog, no arduino-cli call', cliCalls.length === 0, cliCalls.join());
};

const disposeStopsUpdateCheck = () => {
    const { context, stoppedTimers } = startBoardView({
        hasCache: true,
        catalogAgeHours: 1,
    });

    context.subscriptions.forEach((subscription) => subscription.dispose?.());

    const { isDisposed: isTreeViewDisposed } = state.treeViews[BOARDS_VIEW_ID];
    const areBothChecksStopped = stoppedTimers.join() === 'timer 1,timer 2';

    check('extension ends: update checks of both views stopped', areBothChecksStopped, stoppedTimers.join());
    check('extension ends: tree view disposed', isTreeViewDisposed);
};

module.exports = [
    ['package view starts from the cache', startsFromCache],
    ['package view without a cache', loadsWithoutCache],
    ['hidden package view without a cache', loadsWhenShownEmpty],
    ['package update check later', checksForUpdatesLater],
    ['package view without a cache and an old catalog', firstLoadWithOldCatalog],
    ['package update check before the setup', updateCheckWithoutListAsksNothing],
    ['package views end with the extension', disposeStopsUpdateCheck],
];
