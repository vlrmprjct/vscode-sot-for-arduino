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
        ...readOldExtensionUrls(),
    ];
    const httpsUrls = allUrls.map((url) => url.replace(/^http:/, 'https:'));

    return [...new Set(httpsUrls)];
};

// The old extension accepted a list or one text with URLs separated by commas
const readOldExtensionUrls = () => {
    const setting = vscode.workspace.getConfiguration('arduino').get('additionalUrls') ?? [];
    const settingTexts = [setting].flat();
    const urlTexts = settingTexts.flatMap((text) => text.split(','));
    const urls = urlTexts.map((url) => url.trim());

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
