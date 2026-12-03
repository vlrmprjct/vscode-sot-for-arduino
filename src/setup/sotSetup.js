'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const cliLock = require('../cli/cliLock');
const portWatcher = require('../board/portWatcher');
const { saveUserSetting } = require('../common/settings');
const cliInstaller = require('./cliInstaller');
const { writeDefaultCliConfig } = require('./cliConfig');
const { cancelCommand, requireAnswer, requireSuccess, showErrorUnlessCancelled } = require('../common/commandFlow');

const { l10n } = vscode;

const BASIC_PACKAGE_IDS = {
    core: 'arduino:avr',
    lib: 'Arduino_BuiltIn',
};

let runningSetup = null;
const setupDone = new vscode.EventEmitter();


const ensureSetup = () => {
    if (!runningSetup) {
        runningSetup = runSetup().finally(() => {
            runningSetup = null;
        });
    }

    return runningSetup;
};

const trySetup = async () => {
    try {
        await ensureSetup();
        return true;
    } catch (error) {
        showErrorUnlessCancelled(error);
        return false;
    }
};

const selectRoot = async () => {
    await selectRootFolder();
    await ensureSetup();
};


const runSetup = async () => {
    if (!cli.getRoot()) {
        await showMissingRootWarning();
    }

    createSotFolders();

    if (!isCliInstalled()) {
        await showMissingCliWarning();
    }

    if (!isCliInstalled()) {
        cancelCommand();
    }

    cliInstaller.showCliVersionAdvice();

    if (hasCatalogs()) {
        return;
    }

    await loadCatalogs();
    await showBasicSetupQuestion();
};

const showMissingRootWarning = async () => {
    const message = l10n.t('Arduino: No SoT folder chosen yet.');
    const answer = await vscode.window.showWarningMessage(message, { modal: true }, l10n.t('Choose'));

    requireAnswer(answer);
    await selectRootFolder();
};

const selectRootFolder = async () => {
    const currentRoot = cli.getRoot();

    const folders = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        title: l10n.t('Choose the SoT folder'),
        defaultUri: currentRoot ? vscode.Uri.file(currentRoot) : undefined,
    });

    const [rootFolder] = requireAnswer(folders);

    await saveUserSetting('root', rootFolder.fsPath);
};

const createSotFolders = () => {
    const dirs = cli.getDirs();

    const sotFolders = [
        dirs.root,
        dirs.data,
        dirs.downloads,
        dirs.libraries,
    ];

    for (const dir of sotFolders) {
        fs.mkdirSync(dir, { recursive: true });
    }

    if (!fs.existsSync(dirs.config)) {
        writeDefaultCliConfig();
    }
};

const isCliInstalled = () => {
    return fs.existsSync(cli.getDirs().cli);
};

const showMissingCliWarning = async () => {
    const message = l10n.t('Arduino: arduino-cli is missing in {0}.', path.dirname(cli.getDirs().cli));
    const answer = await vscode.window.showWarningMessage(message, { modal: true }, l10n.t('Download'));

    requireAnswer(answer);
    await cliInstaller.installTestedCli();
};

const hasCatalogs = () => {
    return fs.existsSync(path.join(cli.getDirs().data, 'library_index.json'));
};

// Without catalogs arduino-cli downloads them silently on its first call (~30 s without any sign).
const loadCatalogs = async () => {
    const updateBoardIndex = [
        'core',
        'update-index',
    ];
    const updateLibraryIndex = [
        'lib',
        'update-index',
    ];

    await runCliOrFail(updateBoardIndex, l10n.t('Loading board catalog (once)'));
    await runCliOrFail(updateLibraryIndex, l10n.t('Loading library catalog (once)'));
};

const showBasicSetupQuestion = async () => {
    const installButton = l10n.t('Install');
    const question = l10n.t('Install the basic setup like the Arduino IDE? Arduino AVR Boards (Uno, Nano, Mega, Leonardo …) and standard libraries (Servo, LiquidCrystal, SD …), about 150 MB.');
    const answer = await vscode.window.showInformationMessage(question, { modal: true }, installButton);

    if (answer === installButton) {
        await installBasicPackages();
        return;
    }

    setupDone.fire();
};

// Without --no-overwrite arduino-cli would also replace an older installed version with the latest one
const installBasicPackages = async () => {
    const installBoards = [
        'core',
        'install',
        BASIC_PACKAGE_IDS.core,
        '--no-overwrite',
    ];
    const installLibraries = [
        'lib',
        'install',
        BASIC_PACKAGE_IDS.lib,
        '--install-in-builtin-dir',
        '--no-overwrite',
    ];

    try {
        await runCliOrFail(installBoards, l10n.t('Installing Arduino AVR Boards'));
        await runCliOrFail(installLibraries, l10n.t('Installing standard libraries'));

        vscode.window.showInformationMessage(l10n.t('Basic setup installed.'));
    } finally {
        setupDone.fire();
    }
};

const runCliOrFail = async (args, title) => {
    const runInstallation = () => cli.runWithProgress(args, { title });
    const isSuccessful = await cliLock.runExclusively(title, () => portWatcher.runPaused(runInstallation));

    requireSuccess(isSuccessful, title);
};

module.exports = {
    BASIC_PACKAGE_IDS,
    onDidSetup: setupDone.event,
    ensureSetup,
    trySetup,
    selectRoot,
    installBasicPackages,
};
