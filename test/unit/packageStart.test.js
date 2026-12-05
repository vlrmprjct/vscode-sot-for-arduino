'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createTempDir } = require('../support/helpers');

const HOUR_MILLISECONDS = 60 * 60 * 1000;
const BOARDS_VIEW_ID = 'arduinoSot.boards';
const FIRST_LOAD_CALLS = 'setup,core list,board listall';
const LIST = 'esp32,ATTinyCore';
const CACHED_GROUPS = [{
    key: 'installed',
    label: 'Installed',
    items: [
        { id: 'ATTinyCore:avr', label: 'ATTinyCore', version: '1.5.2', update: '' },
        { id: 'esp32:esp32', label: 'esp32', version: '3.3.12', update: '4.0.0' },
    ],
}];

// [case, start, expected arduino-cli calls, expected list]
const START_CASES = [
    ['with a cache: list at once, no call even with an old catalog', { hasCache: true, catalogAgeHours: 30 }, '', LIST],
    ['first start, visible view: loads at once', { catalogAgeHours: 1 }, FIRST_LOAD_CALLS, LIST],
    ['first start, hidden view: nothing loaded', { catalogAgeHours: 1, isHidden: true }, '', ''],
    [
        'first start with an old catalog: board names read once, before the catalog update',
        { catalogAgeHours: 30 },
        `${FIRST_LOAD_CALLS},core update-index,core list`,
        LIST,
    ],
];


const startBoardView = ({ hasCache = false, catalogAgeHours, isHidden = false }) => {
    const context = createContext();
    const cliCalls = [];
    const updateChecks = [];

    state.root = createTempDir('sot-root-');
    state.hiddenTreeViews = ['arduinoSot.libraries'];

    if (isHidden) {
        state.hiddenTreeViews.push(BOARDS_VIEW_ID);
    }

    if (hasCache) {
        context.globalState.update('cache.core', { root: state.root, groups: CACHED_GROUPS });
    }

    context.globalState.update('indexed.core', Date.now() - catalogAgeHours * HOUR_MILLISECONDS);

    stub(global, 'setInterval', (callback) => updateChecks.push(callback));
    stub(src('setup/sotSetup.js'), 'trySetup', async () => cliCalls.push('setup'));
    stub(src('packages/boardSource.js').boardSource, 'loadInstalledGroups', async () => {
        cliCalls.push('core list');
        return JSON.parse(JSON.stringify(CACHED_GROUPS));
    });
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        cliCalls.push(args.join(' '));
        return '';
    });

    const notifyBoardsChanged = () => cliCalls.push('board listall');
    const { core: boardView } = src('packages/packageViews.js').registerPackageViews(context, notifyBoardsChanged);
    const [checkForUpdates] = updateChecks;

    return { boardView, cliCalls, checkForUpdates };
};

const settle = async (boardView) => {
    await boardView.runningLoad;
    await new Promise((resolve) => setImmediate(resolve));
};

const startCases = async () => {
    for (const [caseName, start, expectedCalls, expectedList] of START_CASES) {
        const { boardView, cliCalls } = startBoardView(start);

        await settle(boardView);

        const shownList = boardView.getAllPackages().map((pkg) => pkg.label).join();

        const isExpected = cliCalls.join() === expectedCalls && shownList === expectedList;

        check(caseName, isExpected, `${cliCalls.join()} | ${shownList}`);
    }
};

const loadsWhenShownEmpty = async () => {
    const { boardView, cliCalls } = startBoardView({ catalogAgeHours: 1, isHidden: true });
    const treeView = state.treeViews[BOARDS_VIEW_ID];

    treeView.setVisible(true);
    await settle(boardView);

    check('shown for the first time: loads', cliCalls.join() === FIRST_LOAD_CALLS, cliCalls.join());

    treeView.setVisible(false);
    treeView.setVisible(true);
    await settle(boardView);

    check('shown again with a list: no new load', cliCalls.join() === FIRST_LOAD_CALLS, cliCalls.join());
};

const checksForUpdatesLater = async () => {
    const { cliCalls, checkForUpdates } = startBoardView({ hasCache: true, catalogAgeHours: 30 });

    await checkForUpdates();

    const isUpdated = cliCalls.join() === 'core update-index,core list';

    check('catalog older than a day: update in the background', isUpdated, cliCalls.join());

    cliCalls.length = 0;
    await checkForUpdates();

    check('right after the update: next check does nothing', cliCalls.length === 0, cliCalls.join());
};

const updateCheckWithoutListAsksNothing = async () => {
    const { cliCalls, checkForUpdates } = startBoardView({ catalogAgeHours: 30, isHidden: true });

    await checkForUpdates();

    check('no list yet: no setup dialog, no arduino-cli call', cliCalls.length === 0, cliCalls.join());
};

module.exports = [
    ['package view start', startCases],
    ['hidden package view without a cache', loadsWhenShownEmpty],
    ['package update check later', checksForUpdatesLater],
    ['package update check before the setup', updateCheckWithoutListAsksNothing],
];
