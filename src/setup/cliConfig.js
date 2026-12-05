'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const { getIdeLocations } = require('../ide/arduinoIde');
const { parseYamlList } = require('../common/yamlText');


const writeDefaultCliConfig = () => {
    const boardUrls = loadLegacyBoardUrls();
    const urlLines = boardUrls.length > 0 ? boardUrls.map((url) => `    - ${url}`) : ['    []'];

    const lines = [
        '# Configuration for arduino-cli (extension "SoT for Arduino").',
        '# The folders (boards, libraries, downloads) are set by the extension,',
        '# that is why there are no paths here.',
        'board_manager:',
        '  additional_urls:',
        ...urlLines,
        'updater:',
        '  enable_notification: false',
        '',
    ];

    fs.writeFileSync(cli.getDirs().config, lines.join('\n'));
};

const loadLegacyBoardUrls = () => {
    const existingFiles = getLegacyConfigFiles().filter((file) => fs.existsSync(file));
    const configTexts = existingFiles.map((file) => fs.readFileSync(file, 'utf8'));
    const urlsFromFiles = configTexts.flatMap((configText) => parseYamlList(configText, 'additional_urls'));
    const allUrls = [
        ...urlsFromFiles,
        ...readIde1Urls(),
        ...readOldExtensionUrls(),
    ];
    const httpsUrls = allUrls.map((url) => url.replace(/^http:/, 'https:'));

    return [...new Set(httpsUrls)];
};

// Arduino IDE 1.8 keeps them in preferences.txt as one line, separated by commas
const readIde1Urls = () => {
    const { ide1Installations } = getIdeLocations();
    const preferencesFiles = ide1Installations.map(({ dataDir }) => path.join(dataDir, 'preferences.txt'));
    const existingFiles = preferencesFiles.filter((file) => fs.existsSync(file));

    return existingFiles.flatMap((file) => {
        const preferences = fs.readFileSync(file, 'utf8');
        const urlsMatch = preferences.match(/^boardsmanager\.additional\.urls=(?<urls>.*)$/m);

        return splitUrlText(urlsMatch?.groups.urls ?? '');
    });
};

// The old extension accepted a list or one text with URLs separated by commas
const readOldExtensionUrls = () => {
    const setting = vscode.workspace.getConfiguration('arduino').get('additionalUrls') ?? [];
    const settingTexts = [setting].flat();

    return settingTexts.flatMap(splitUrlText);
};

const splitUrlText = (urlText) => {
    const urls = urlText.split(',').map((url) => url.trim());

    return urls.filter(Boolean);
};

const getLegacyConfigFiles = () => {
    const { homeDir, ide1Installations } = getIdeLocations();

    return [
        ...ide1Installations.map(({ dataDir }) => path.join(dataDir, 'arduino-cli.yaml')),
        path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml'),
    ];
};

module.exports = {
    writeDefaultCliConfig,
};
