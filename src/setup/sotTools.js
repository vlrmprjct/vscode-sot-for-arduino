'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const cliLock = require('../cli/cliLock');
const { boardSource } = require('../packages/boardSource');
const { confirmOrCancel, requireAnswer, showNotificationProgress } = require('../common/commandFlow');
const { parseYamlList } = require('../common/yamlText');

const { l10n } = vscode;

const BOARD_URLS_KEY = 'board_manager.additional_urls';
const EXAMPLE_BOARD_URL = 'https://espressif.github.io/arduino-esp32/package_esp32_index.json';
const BYTES_PER_MEGABYTE = 1024 * 1024;


const editCliConfig = async () => {
    await vscode.window.showTextDocument(vscode.Uri.file(cli.getDirs().config));
};

const addBoardUrl = async () => {
    const answer = await vscode.window.showInputBox({
        title: l10n.t('Add board source'),
        prompt: l10n.t('URL of the package index from the board vendor (Boards Manager URL)'),
        placeHolder: EXAMPLE_BOARD_URL,
        ignoreFocusOut: true,
        validateInput: validateBoardUrl,
    });

    const url = requireAnswer(answer).trim();
    const errorMessage = await cliLock.runExclusively(l10n.t('Add board source'), () => addAndLoadBoardUrl(url));

    if (errorMessage) {
        throw new Error(l10n.t('The board source could not be loaded and was not added. {0}', errorMessage));
    }

    const searchButton = l10n.t('Search');
    const choice = await vscode.window.showInformationMessage(
        l10n.t('Board source added. Search for its board package now?'),
        searchButton,
    );

    if (choice === searchButton) {
        await vscode.commands.executeCommand('arduinoSot.core.search');
    }
};

// arduino-cli loads the index only from the configuration, so the URL goes in first and out again on failure
const addAndLoadBoardUrl = async (url) => {
    const isNewUrl = !loadBoardUrls().includes(url);

    await changeBoardUrls('add', url);

    const errorMessage = await showNotificationProgress(l10n.t('Loading board source …'), () => loadBoardIndex(url));
    const isAddedInVain = Boolean(errorMessage) && isNewUrl;

    if (isAddedInVain) {
        await changeBoardUrls('remove', url);
    }

    return errorMessage;
};

const loadBoardUrls = () => {
    const configFile = cli.getDirs().config;
    const configText = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';

    return parseYamlList(configText, 'additional_urls');
};

const changeBoardUrls = (action, url) => {
    return cli.runCommand([
        'config',
        action,
        BOARD_URLS_KEY,
        url,
    ]);
};

// ARDUINO_CONFIG_FILE: every command typed in the terminal uses the SoT configuration,
// and no path has to be quoted for a shell that is not known here
const openCliTerminal = (cwd) => {
    const dirs = cli.getDirs();
    const env = cli.getCliEnv();
    const pathKey = findPathKey(env);

    env[pathKey] = path.dirname(dirs.cli) + path.delimiter + (env[pathKey] ?? '');
    env.ARDUINO_CONFIG_FILE = dirs.config;

    const terminal = vscode.window.createTerminal({
        name: 'arduino-cli',
        env,
        cwd,
    });

    terminal.show();
    terminal.sendText('arduino-cli config dump');
};

// Windows names the variable "Path", a second one named "PATH" would compete with it
const findPathKey = (env) => {
    return Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
};

// arduino-cli names the downloaded index after the file of the URL, without one loadBoardIndex could not check it
const validateBoardUrl = (text) => {
    const url = text.trim();
    const isUrl = /^https?:\/\/\S+$/.test(url) && URL.canParse(url);

    if (!isUrl) {
        return l10n.t('Enter a URL starting with https:// or http://');
    }

    const hasIndexFile = path.basename(new URL(url).pathname) !== '';

    return hasIndexFile ? undefined : l10n.t('Enter the URL of the index file, e.g. {0}', EXAMPLE_BOARD_URL);
};

// update-index also fails for other unreachable sources, so only the downloaded index file
// of the new source tells whether it works. arduino-cli names it after the last part of the URL.
// A file of the same name may exist already (same source added before), then it has to be new.
const loadBoardIndex = async (url) => {
    const indexFile = path.join(cli.getDirs().data, path.basename(new URL(url).pathname));
    const timeBefore = readChangeTime(indexFile);
    const updateError = await updateBoardIndexes();

    if (readChangeTime(indexFile) !== timeBefore) {
        return '';
    }

    return updateError || l10n.t('No package index was found at this URL.');
};

const readChangeTime = (file) => {
    return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
};

const updateBoardIndexes = async () => {
    try {
        await cli.runCommand(boardSource.updateIndexArgs);
        return '';
    } catch (error) {
        return error.message;
    }
};

const cleanDownloadCache = async () => {
    const size = formatMegabytes(await readDirSize(cli.getDirs().downloads));

    await confirmOrCancel(
        l10n.t('Delete the download cache ({0})?', size),
        l10n.t('Archives of installed packages. arduino-cli downloads them again when it needs them.'),
        l10n.t('Delete'),
    );
    await cliLock.runExclusively(l10n.t('Clean download cache'), () => cli.runCommand([
        'cache',
        'clean',
    ]));

    vscode.window.showInformationMessage(l10n.t('Download cache deleted, {0} freed.', size));
};

const readDirSize = async (dir) => {
    const entries = fs.existsSync(dir) ? await fs.promises.readdir(dir, { withFileTypes: true }) : [];
    const sizes = await Promise.all(entries.map((entry) => {
        const entryPath = path.join(dir, entry.name);

        return entry.isDirectory() ? readDirSize(entryPath) : readFileSize(entryPath);
    }));

    return sizes.reduce((total, size) => total + size, 0);
};

const readFileSize = async (file) => {
    const { size } = await fs.promises.stat(file);

    return size;
};

const formatMegabytes = (bytes) => {
    return `${Math.round(bytes / BYTES_PER_MEGABYTE).toLocaleString()} MB`;
};

module.exports = {
    addBoardUrl,
    cleanDownloadCache,
    editCliConfig,
    openCliTerminal,
};
