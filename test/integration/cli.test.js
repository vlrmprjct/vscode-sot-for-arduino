'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src, restartExtension, createMemento, findSotFolder } = require('../support/toolkit');

const SOT_FOLDER = findSotFolder();

const sharedGlobalState = createMemento();

const UPDATABLE_PACKAGES = [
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
    {
        id: 'arduino:avr',
        label: 'Arduino AVR Boards',
        version: '1.8.8',
        update: '',
    },
];


const isCliAvailable = () => {
    return Boolean(SOT_FOLDER) && fs.existsSync(path.join(SOT_FOLDER, 'cli'));
};

const registerViews = () => {
    state.root = SOT_FOLDER;

    const context = {
        subscriptions: [],
        globalState: sharedGlobalState,
    };

    return src('packages/packageViews.js').registerPackageViews(context, () => { });
};

const waitForLoading = async (views) => {
    const runningLoads = Object.values(views).map((view) => view.runningLoad);

    await Promise.all(runningLoads);
};

const startViews = async () => {
    const views = registerViews();

    await waitForLoading(views);

    return views;
};

const getGroupChildren = (view, groupKey) => {
    const groupItem = view.getChildren().find((item) => item.key === groupKey);

    return groupItem ? view.getChildren(groupItem) : [];
};


const realData = async () => {
    await sharedGlobalState.update('indexed.core', Date.now());
    await sharedGlobalState.update('indexed.lib', Date.now());

    const views = await startViews();
    const boardItems = getGroupChildren(views.core, 'installed');
    const hasAvr = boardItems.some((item) => item.pkg.id === 'arduino:avr');

    check('board packages: Arduino AVR Boards installed', hasAvr, boardItems.map((item) => item.label).join(', '));

    const versionJson = await src('cli/cli.js').runJson(['version']);
    const { TESTED_CLI_VERSION } = src('setup/cliInstaller.js');

    check(
        'arduino-cli in the SoT folder is the tested version (raise TESTED_CLI_VERSION when these tests pass)',
        versionJson.VersionString === TESTED_CLI_VERSION,
        `${versionJson.VersionString} / ${TESTED_CLI_VERSION}`,
    );

    const libraryGroups = views.lib.getChildren().map((item) => item.key).join();
    const expectedLibraryGroups = [
        'installed,builtin',
        'installed',
    ];

    check(
        'libraries: sections Installed (+ Built-in)',
        expectedLibraryGroups.includes(libraryGroups),
        libraryGroups,
    );

    const { isNewer } = src('common/versions.js');
    const libraryItems = [
        ...getGroupChildren(views.lib, 'installed'),
        ...getGroupChildren(views.lib, 'builtin'),
    ];
    const sameVersionUpdates = libraryItems.filter((item) => {
        return item.pkg.update && !isNewer(item.pkg.update, item.pkg.version);
    });

    check(
        'no updates to the same version (2.71 → 2.71.0, Servo)',
        sameVersionUpdates.length === 0,
        sameVersionUpdates.map((item) => item.label).join(', '),
    );
};

const search = async () => {
    const views = await startViews();

    state.answers.push('Bounce2');
    await views.lib.showSearch();

    const [firstHit] = getGroupChildren(views.lib, 'search');

    check('search "Bounce2": exact match first', firstHit?.pkg.id === 'Bounce2', firstHit?.label);
    check('entries know their view (buttons)', firstHit?.owner === views.lib);
};

const cache = async () => {
    restartExtension();

    const startTime = Date.now();
    const views = registerViews();
    const elapsedMilliseconds = Date.now() - startTime;
    const isVisible = views.core.getChildren().length > 0 && views.lib.getChildren().length > 0;

    check('second start: content immediately from the cache', isVisible, `${elapsedMilliseconds} ms`);

    await waitForLoading(views);
};

const copyPackage = (pkg) => {
    return { ...pkg };
};

const updateAll = async () => {
    const views = await startViews();
    const { core: boardView } = views;
    const installed = { packages: UPDATABLE_PACKAGES.map(copyPackage) };
    const cliCalls = [];

    stub(boardView.source, 'loadInstalledGroups', async () => {
        return [{
            key: 'installed',
            label: 'Installed',
            items: installed.packages.map(copyPackage),
        }];
    });

    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        const installTarget = args[2];
        const busyTexts = [...boardView.busyTextById.values()].join();

        cliCalls.push(`${installTarget} [${busyTexts}]`);

        installed.packages = installed.packages.map((pkg) => {
            const isUpdated = installTarget.startsWith(`${pkg.id}@`);

            if (!isUpdated) {
                return pkg;
            }

            return {
                ...pkg,
                version: pkg.update,
                update: '',
            };
        });

        return true;
    });

    await boardView.loadInstalledPackages();

    check('"update all" is shown', state.contextKeys['arduinoSot.core.hasUpdates'] === true);

    await src('packages/packageActions.js').updateAllPackages(boardView);

    const eachWithSpinner = cliCalls.length === 2 && cliCalls.every((call) => call.includes('updating'));
    const isFinished = state.contextKeys['arduinoSot.core.hasUpdates'] === false && boardView.busyTextById.size === 0;

    check('confirmation names the count', state.said[0] === 'Update 2 board packages?', state.said[0]);
    check('one after the other, each with a spinner', eachWithSpinner, cliCalls.join(' | '));
    check('afterwards hidden, no spinner left', isFinished);
};

const portSearch = async () => {
    state.root = SOT_FOLDER;

    const startTime = Date.now();
    const ports = await src('board/serialPorts.js').loadSerialPorts();
    const elapsedMilliseconds = Date.now() - startTime;

    check('port search: list from serial-discovery', Array.isArray(ports), String(ports));
    check('port search: within one second', elapsedMilliseconds < 1000, `${elapsedMilliseconds} ms`);
};

const skipped = () => { };

module.exports = isCliAvailable()
    ? [
        ['real data', realData],
        ['port search', portSearch],
        ['search', search],
        ['cache', cache],
        ['update all', updateAll],
    ]
    : [
        ['skipped: no SoT folder set up (VS Code setting arduinoSot.root or ARDUINO_SOT)', skipped],
    ];
