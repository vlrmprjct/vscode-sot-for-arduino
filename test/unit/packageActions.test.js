'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createTempDir, runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


// One board package installed, arduino-cli is replaced: its calls are recorded, the list is read again after each
const startPackageViews = ({ installedBoards = [], installedLibraries = [] } = {}) => {
    state.root = createTempDir('sot-root-');

    const views = src('packages/packageViews.js').registerPackageViews(createContext(), () => { });
    const cliCalls = [];

    stub(views.core.source, 'loadInstalledGroups', async () => {
        return [{ key: 'installed', label: 'Installed', items: installedBoards.map((pkg) => ({ ...pkg })) }];
    });
    stub(views.lib.source, 'loadInstalledGroups', async () => {
        return [{ key: 'installed', label: 'Installed', items: installedLibraries.map((pkg) => ({ ...pkg })) }];
    });
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        cliCalls.push(args.join(' '));
        return true;
    });

    return {
        ...views,
        cliCalls,
    };
};

const installAndLibraryInBuiltinFolder = async () => {
    const builtinServo = { id: 'Servo', label: 'Servo', version: '1.2.0', update: '1.3.0', builtin: true };
    const { core: boardView, lib: libraryView, cliCalls } = startPackageViews({ installedLibraries: [builtinServo] });
    const packageActions = src('packages/packageActions.js');
    const esp32Hit = { id: 'esp32:esp32', label: 'esp32', latest: '3.0.7' };

    await runAsCommand(() => packageActions.installPackage(boardView, esp32Hit));
    await libraryView.loadInstalledPackages();

    const [servo] = libraryView.getUpdatablePackages();

    await runAsCommand(() => packageActions.updatePackage(libraryView, servo));

    const [installCall, updateCall] = cliCalls;

    check('install: latest version of the catalog', installCall === 'core install esp32:esp32@3.0.7', installCall);
    check('no spinner left after the install', boardView.busyTextByKey.size === 0);
    check(
        'built-in library: updated in its own folder',
        updateCall === 'lib install Servo@1.3.0 --install-in-builtin-dir',
        updateCall,
    );
};

// arduino-cli leaves empty folders behind, only those go, a file of another package stays
const removeWithCleanUp = async () => {
    const miniCore = { id: 'MiniCore:avr', label: 'MiniCore', version: '3.0.2', update: '' };
    const { core: boardView, cliCalls } = startPackageViews({ installedBoards: [miniCore] });
    const packagesDir = path.join(src('cli/cli.js').getDirs().data, 'packages');
    const emptyHardwareDir = path.join(packagesDir, 'MiniCore', 'hardware', 'avr');
    const keptToolFile = path.join(packagesDir, 'MiniCore', 'tools', 'avrdude', 'avrdude.conf');
    const otherVendorDir = path.join(packagesDir, 'arduino', 'hardware', 'avr');
    const { removePackage: removeAction } = src('packages/packageActions.js');
    const removePackage = () => runAsCommand(() => removeAction(boardView, miniCore));

    fs.mkdirSync(emptyHardwareDir, { recursive: true });
    fs.mkdirSync(path.dirname(keptToolFile), { recursive: true });
    fs.writeFileSync(keptToolFile, '');
    fs.mkdirSync(otherVendorDir, { recursive: true });

    state.answers.push('Cancel');
    await removePackage();

    check('declined: arduino-cli not called', cliCalls.length === 0, cliCalls);
    check('declined: nothing removed', fs.existsSync(emptyHardwareDir));

    await removePackage();

    check('confirmed: uninstall', cliCalls.join() === 'core uninstall MiniCore:avr', cliCalls);
    check('empty folders of the package removed', !fs.existsSync(path.join(packagesDir, 'MiniCore', 'hardware')));
    check('a file of the package stays', fs.existsSync(keptToolFile));
    check('folders of another vendor stay', fs.existsSync(otherVendorDir));
};

const pickVersion = async () => {
    const installedEsp32 = { id: 'esp32:esp32', label: 'esp32', version: '3.0.7', update: '' };
    const { core: boardView, cliCalls } = startPackageViews({ installedBoards: [installedEsp32] });
    const packageActions = src('packages/packageActions.js');
    const versions = [
        '2.0.17',
        '3.0.7',
        '3.3.12',
    ];

    const shownItems = [];

    await boardView.loadInstalledPackages();
    stub(boardView.source, 'searchPackages', async () => [{ id: 'esp32:esp32', label: 'esp32', versions }]);
    stub(vscode.window, 'showQuickPick', async (items) => {
        shownItems.push(...items);
        return items.find((item) => item.label === '2.0.17');
    });

    await runAsCommand(() => packageActions.selectPackageVersion(boardView, installedEsp32));

    const shownVersions = shownItems.map((item) => `${item.label}${item.description ? '*' : ''}`).join();

    check('newest first, the installed one marked', shownVersions === '3.3.12,3.0.7*,2.0.17', shownVersions);
    check('chosen version installed', cliCalls.join() === 'core install esp32:esp32@2.0.17', cliCalls);

    stub(boardView.source, 'searchPackages', async () => []);
    state.said.length = 0;
    await runAsCommand(() => packageActions.selectPackageVersion(boardView, { id: 'local:avr', label: 'Local' }));

    check('not in the catalog: said so', state.said.some((text) => text.includes('not in the catalog')), state.said);
};

module.exports = [
    ['install, and a library in the built-in folder', installAndLibraryInBuiltinFolder],
    ['remove with clean up', removeWithCleanUp],
    ['pick a version', pickVersion],
];
