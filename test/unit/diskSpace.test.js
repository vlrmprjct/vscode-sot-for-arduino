'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, removeDir, runAsCommand } = require('../support/helpers');

const MEGABYTE = 1024 * 1024;
const HOME_VARIABLES = [
    'USERPROFILE',
    'HOME',
];
const BOARD_URLS = [
    'https://example.com/package_one_index.json',
    'https://example.com/package_two_index.json',
];


const cleanDownloadCache = async () => {
    state.root = createTempDir('sot-root-');

    const archiveDir = path.join(state.root, 'downloads', 'packages');
    const cliCalls = [];

    fs.mkdirSync(archiveDir, { recursive: true });
    fs.writeFileSync(path.join(archiveDir, 'core.zip'), Buffer.alloc(2 * MEGABYTE));
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        cliCalls.push(args.join(' '));
        return '';
    });

    await runAsCommand(() => src('setup/sotTools.js').cleanDownloadCache());

    const isSizeShown = state.said.some((message) => message.includes('2 MB'));

    check('download cache: arduino-cli cleans it', cliCalls.join() === 'cache clean', cliCalls.join());
    check('download cache: freed size is shown', isSizeShown, state.said.join(' | '));

    removeDir(state.root);
};

const linkArduinoIde = async () => {
    const homeDir = createTempDir('sot-home-');
    const originalValues = HOME_VARIABLES.map((name) => [
        name,
        process.env[name],
    ]);
    const ideConfigFile = path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml');
    const settingCalls = [];

    state.root = path.join(homeDir, 'ArduinoSoT');
    HOME_VARIABLES.forEach((name) => {
        process.env[name] = homeDir;
    });
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));
    fs.mkdirSync(path.dirname(ideConfigFile), { recursive: true });
    fs.mkdirSync(state.root, { recursive: true });
    fs.writeFileSync(ideConfigFile, 'locale: en\n');
    fs.writeFileSync(path.join(state.root, 'arduino-cli.yaml'), `board_manager:\n    additional_urls:\n        - ${BOARD_URLS.join('\n        - ')}\n`);

    stub(childProcess, 'execFile', (file, args, options, callback) => {
        settingCalls.push(args);
        callback(null, '', '');
    });

    const linkArduinoIdeTwice = async () => {
        await runAsCommand(() => src('ide/arduinoIdeLink.js').linkArduinoIde());
        fs.writeFileSync(ideConfigFile, 'already linked\n');
        await runAsCommand(() => src('ide/arduinoIdeLink.js').linkArduinoIde());
    };

    try {
        await linkArduinoIdeTwice();
    } finally {
        originalValues.forEach(([name, value]) => {
            process.env[name] = value;
        });
    }

    const settings = new Map(settingCalls.map((args) => [
        args[2],
        args.slice(3, args.indexOf('--config-file')),
    ]));
    const writesIdeFile = settingCalls.every((args) => args.at(-1) === ideConfigFile);
    const [dataDir] = settings.get('directories.data') ?? [];
    const [downloadsDir] = settings.get('directories.downloads') ?? [];
    const [userDir] = settings.get('directories.user') ?? [];
    const boardUrls = settings.get('board_manager.additional_urls') ?? [];

    const backupText = fs.readFileSync(`${ideConfigFile}.bak`, 'utf8');

    check('IDE link: the original settings stay in the backup, also after a second run', backupText === 'locale: en\n', backupText);
    check('IDE link: only the settings file of the IDE is written', settingCalls.length > 0 && writesIdeFile);
    check(
        'IDE link: boards and downloads of the SoT folder',
        dataDir === path.join(state.root, 'boards') && downloadsDir === path.join(state.root, 'downloads'),
        JSON.stringify([...settings]),
    );
    check('IDE link: sketchbook and libraries in the SoT folder', userDir === state.root);
    check('IDE link: board sources of the SoT folder', boardUrls.join() === BOARD_URLS.join(), boardUrls.join());

    removeDir(homeDir);
};

module.exports = [
    ['clean download cache', cleanDownloadCache],
    ['let the Arduino IDE use the SoT folder', linkArduinoIde],
];
