'use strict';

const vscode = require('vscode');
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const util = require('util');
const cli = require('../cli/cli');
const { runInstallation } = require('../cli/installation');
const monitor = require('../monitor/monitor');
const { showQuickPickOrCancel } = require('../common/quickPick');
const { createCommandHandler, showNotificationProgress } = require('../common/commandFlow');
const { isNewer } = require('../common/versions');
const cliDownload = require('./cliDownload');

const { l10n } = vscode;

// Builds and package views read the text and JSON output of arduino-cli, which changed between versions.
const TESTED_CLI_VERSION = '1.6.0';

const WINDOWS_DIR = process.env.SystemRoot || 'C:\\Windows';
const TAR_PATH = process.platform === 'win32' ? path.join(WINDOWS_DIR, 'System32', 'tar.exe') : 'tar';
const EXTRACT_TIMEOUT_MILLISECONDS = 60 * 1000;

const execFile = util.promisify(childProcess.execFile);

let hasCheckedCliVersion = false;


const installTestedCli = async () => {
    const installedVersion = await readInstalledCliVersion();

    return runWithCliProgress((progress) => {
        return downloadCli(progress, TESTED_CLI_VERSION, installedVersion);
    });
};

const selectAndInstallCli = async () => {
    const latestVersion = await runWithCliProgress((progress) => {
        progress.report({ message: l10n.t('Looking for the latest version …') });

        return cliDownload.loadLatestCliVersion();
    });
    const installedVersion = await readInstalledCliVersion();
    const choices = createVersionChoices(installedVersion, latestVersion);
    const choice = await showQuickPickOrCancel(choices, l10n.t('arduino-cli version'));

    if (choice.version === installedVersion) {
        vscode.window.showInformationMessage(l10n.t('arduino-cli {0} is up to date.', installedVersion));
        return;
    }

    await runWithCliProgress((progress) => {
        return downloadCli(progress, choice.version, installedVersion);
    });
};

// A different major version usually means changed output formats,
// an older version remains after an update of the extension that was tested with a newer arduino-cli.
const showCliVersionAdvice = async () => {
    if (hasCheckedCliVersion) {
        return;
    }

    hasCheckedCliVersion = true;

    const installedVersion = await readInstalledCliVersion();
    const showAdvice = {
        untested: showUntestedCliWarning,
        outdated: showTestedCliUpdate,
        ok: () => { },
    };

    showAdvice[getCliVersionAdvice(installedVersion)](installedVersion);
};

const getCliVersionAdvice = (installedVersion) => {
    if (!isTestedMajorVersion(installedVersion)) {
        return 'untested';
    }

    if (isNewer(TESTED_CLI_VERSION, installedVersion)) {
        return 'outdated';
    }

    return 'ok';
};


const showTestedCliUpdate = (installedVersion) => {
    const updateButton = l10n.t('Update');
    const message = l10n.t('arduino-cli {0} is tested with this version of the extension (installed: {1}).', TESTED_CLI_VERSION, installedVersion);

    vscode.window.showInformationMessage(message, updateButton).then((answer) => {
        if (answer === updateButton) {
            createCommandHandler(installTestedCli)();
        }
    });
};

const showUntestedCliWarning = (installedVersion) => {
    const selectButton = l10n.t('Choose Version');
    const warning = l10n.t('arduino-cli {0} has not been tested with this extension (tested: {1}). Builds and package views may not work.', installedVersion, TESTED_CLI_VERSION);

    vscode.window.showWarningMessage(warning, selectButton).then((answer) => {
        if (answer === selectButton) {
            vscode.commands.executeCommand('arduinoSot.updateCli');
        }
    });
};


const runWithCliProgress = (task) => {
    return showNotificationProgress('arduino-cli', task);
};

const createVersionChoices = (installedVersion, latestVersion) => {
    const testedChoice = {
        label: TESTED_CLI_VERSION,
        description: l10n.t('tested with this extension'),
        version: TESTED_CLI_VERSION,
    };
    const latestChoice = {
        label: latestVersion,
        description: l10n.t('latest, not tested with this extension'),
        version: latestVersion,
    };
    const isLatestTested = latestVersion === TESTED_CLI_VERSION;
    const choices = [testedChoice];

    if (!isLatestTested) {
        choices.push(latestChoice);
    }

    return choices.map((choice) => {
        const isInstalled = choice.version === installedVersion;

        return {
            ...choice,
            detail: isInstalled ? l10n.t('installed') : undefined,
        };
    });
};

const isTestedMajorVersion = (version) => {
    if (!version) {
        return true;
    }

    const [majorVersion] = version.split('.');
    const [testedMajorVersion] = TESTED_CLI_VERSION.split('.');

    return majorVersion === testedMajorVersion;
};

const readInstalledCliVersion = async () => {
    try {
        const { VersionString: version } = await cli.runJson(['version']);

        return version;
    } catch {
        return '';
    }
};

// Every download gets a folder of its own: two at the same time would delete each other's archive
const downloadCli = async (progress, version, installedVersion) => {
    const dirs = cli.getDirs();

    progress.report({ message: l10n.t('Downloading {0} …', version) });

    const { archiveName, content } = await cliDownload.downloadArchive(version);
    const downloadDir = fs.mkdtempSync(path.join(dirs.downloads, 'cli-'));
    const archiveFile = path.join(downloadDir, archiveName);
    const newCliFile = path.join(downloadDir, cli.CLI_EXE_NAME);

    const extractArgs = [
        '-xf',
        archiveFile,
        '-C',
        downloadDir,
    ];

    try {
        const extractOptions = {
            windowsHide: true,
            timeout: EXTRACT_TIMEOUT_MILLISECONDS,
        };

        fs.writeFileSync(archiveFile, content);
        await execFile(TAR_PATH, extractArgs, extractOptions);

        await runInstallation(l10n.t('Update arduino-cli'), () => replaceCli(newCliFile));
    } finally {
        fs.rmSync(downloadDir, {
            recursive: true,
            force: true,
        });
    }

    const versionText = installedVersion ? `${installedVersion} → ${version}` : version;

    vscode.window.showInformationMessage(l10n.t('arduino-cli {0} installed.', versionText));
};

// Windows locks a running exe: the serial monitor pauses and running queries end before the file is replaced
const replaceCli = async (newCliFile) => {
    const cliFile = cli.getDirs().cli;
    const monitorToReopen = await monitor.suspendMonitor();

    try {
        await cli.waitForQueries();
        fs.mkdirSync(path.dirname(cliFile), { recursive: true });
        replaceCliFile(newCliFile, cliFile);
    } finally {
        monitor.resumeMonitor(monitorToReopen);
    }
};

// Copied beside it and renamed: a copy that breaks off (disk full, file locked) leaves the old arduino-cli whole
const replaceCliFile = (newCliFile, cliFile) => {
    const copiedFile = `${cliFile}.new`;

    try {
        fs.copyFileSync(newCliFile, copiedFile);
        fs.renameSync(copiedFile, cliFile);
    } finally {
        fs.rmSync(copiedFile, { force: true });
    }
};

module.exports = {
    TESTED_CLI_VERSION,
    installTestedCli,
    selectAndInstallCli,
    showCliVersionAdvice,
    getCliVersionAdvice,
    createVersionChoices,
    isTestedMajorVersion,
};
