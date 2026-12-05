'use strict';

const vscode = require('vscode');
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const util = require('util');
const cli = require('../cli/cli');
const { logRun } = require('../cli/cliLog');
const arduinoIde = require('./arduinoIde');
const arduinoImport = require('./arduinoImport');
const { confirmOrCancel, requireAnswer } = require('../common/commandFlow');
const { parseYamlList } = require('../common/yamlText');

const { l10n } = vscode;

const execFile = util.promisify(childProcess.execFile);


// Only IDE 2 can be pointed elsewhere, IDE 1.8 always uses its own data folder.
const linkArduinoIde = async () => {
    const ide2 = arduinoIde.loadArduinoIdes().find((ide) => ide.settingsFile);

    if (!ide2) {
        throw new Error(l10n.t('No settings of the Arduino IDE 2 found. Start the IDE once first.'));
    }

    const { settingsFile } = ide2;
    const backupFile = `${settingsFile}.bak`;

    await confirmOrCancel(
        l10n.t('Let the Arduino IDE use the boards and libraries of the SoT folder?'),
        l10n.t('Close the Arduino IDE first. Its settings are kept as {0}. Do not install packages in the IDE and here at the same time.', backupFile),
        l10n.t('Use SoT Folder'),
    );
    await offerImportFirst(ide2);

    saveFirstBackup(settingsFile, backupFile);
    await addIdeBoardUrlsToSot(settingsFile);

    for (const setting of loadIdeSettings()) {
        await setIdeSetting(settingsFile, setting);
    }

    arduinoIde.updateIdeMenus();
    vscode.window.showInformationMessage(
        l10n.t('The Arduino IDE now uses the SoT folder. Its old folder of board packages can be deleted once the IDE works.'),
    );
};

// After the switch the IDE no longer names its old folders, so they could not be imported any more
const offerImportFirst = async (ide2) => {
    if (arduinoImport.findImportsOfIde(ide2).length === 0) {
        return;
    }

    const importButton = l10n.t('Import First');
    const dialogOptions = {
        modal: true,
        detail: l10n.t('Packages that are already in the SoT folder are skipped. Without the import, packages that only the IDE has have to be installed again.'),
    };
    const answer = await vscode.window.showWarningMessage(
        l10n.t('Import the board packages and libraries of the Arduino IDE first?'),
        dialogOptions,
        importButton,
        l10n.t('Skip Import'),
    );

    if (requireAnswer(answer) === importButton) {
        await arduinoImport.importEverythingFromIde(ide2);
    }
};

const saveFirstBackup = (settingsFile, backupFile) => {
    if (!fs.existsSync(backupFile)) {
        fs.copyFileSync(settingsFile, backupFile);
    }
};

// Both use the same board packages afterwards, so both need the sources of all of them
const addIdeBoardUrlsToSot = async (settingsFile) => {
    const sotUrls = loadBoardUrls(cli.getDirs().config);
    const ideUrls = loadBoardUrls(settingsFile);
    const missingUrls = ideUrls.filter((url) => !sotUrls.includes(url));

    if (missingUrls.length === 0) {
        return;
    }

    await cli.runCommand([
        'config',
        'add',
        'board_manager.additional_urls',
        ...missingUrls,
    ]);
};

const loadBoardUrls = (configFile) => {
    return parseYamlList(fs.readFileSync(configFile, 'utf8'), 'additional_urls');
};

const loadIdeSettings = () => {
    const dirs = cli.getDirs();
    const boardUrls = loadBoardUrls(dirs.config);

    const settings = [
        ['directories.data', dirs.data],
        ['directories.downloads', dirs.downloads],
        ['directories.user', dirs.root],
        ['directories.builtin.libraries', path.join(dirs.data, 'libraries')],
        ['board_manager.additional_urls', ...boardUrls],
    ];

    return settings.filter(([, ...values]) => values.length > 0);
};

// Without the SoT environment: arduino-cli would write those variables into the file of the IDE as well
const setIdeSetting = (settingsFile, [key, ...values]) => {
    const args = [
        'config',
        'set',
        key,
        ...values,
        '--config-file',
        settingsFile,
    ];

    return logRun(args, execFile(cli.getDirs().cli, args, { windowsHide: true }));
};

module.exports = {
    linkArduinoIde,
};
