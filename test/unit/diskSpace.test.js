'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, runAsCommand } = require('../support/helpers');

const HOME_VARIABLES = ['USERPROFILE', 'HOME'];
const BOARD_URLS = ['https://example.com/package_one_index.json', 'https://example.com/package_two_index.json'];


const linkArduinoIde = async () => {
    const homeDir = createTempDir('sot-home-');
    const ideConfigFile = path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml');
    const ideOnlyUrl = 'https://example.com/package_three_index.json';
    const ideConfig = `locale: en\nboard_manager:\n  additional_urls:\n    - ${ideOnlyUrl}\n`;
    const settingCalls = [];
    const sotConfigCalls = [];

    state.root = path.join(homeDir, 'ArduinoSoT');
    HOME_VARIABLES.forEach((name) => stub(process.env, name, homeDir));
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));
    fs.mkdirSync(path.dirname(ideConfigFile), { recursive: true });
    fs.mkdirSync(state.root, { recursive: true });
    fs.writeFileSync(ideConfigFile, ideConfig);
    fs.writeFileSync(path.join(state.root, 'arduino-cli.yaml'), `board_manager:\n    additional_urls:\n        - ${BOARD_URLS.join('\n        - ')}\n`);

    stub(childProcess, 'execFile', (file, args, options, callback) => {
        settingCalls.push(args);
        callback(null, '', '');
    });
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        const [, , , ...addedUrls] = args;
        const addedLines = addedUrls.map((url) => `        - ${url}\n`);

        sotConfigCalls.push(args.join(' '));
        fs.appendFileSync(path.join(state.root, 'arduino-cli.yaml'), addedLines.join(''));
        return '';
    });

    await runAsCommand(() => src('ide/arduinoIdeLink.js').linkArduinoIde());
    fs.writeFileSync(ideConfigFile, 'already linked\n');
    await runAsCommand(() => src('ide/arduinoIdeLink.js').linkArduinoIde());

    const settings = new Map(settingCalls.map((args) => [args[2], args.slice(3, args.indexOf('--config-file'))]));
    const writesIdeFile = settingCalls.every((args) => args.at(-1) === ideConfigFile);
    const [dataDir] = settings.get('directories.data') ?? [];
    const [downloadsDir] = settings.get('directories.downloads') ?? [];
    const [userDir] = settings.get('directories.user') ?? [];
    const boardUrls = settings.get('board_manager.additional_urls') ?? [];

    const backupText = fs.readFileSync(`${ideConfigFile}.bak`, 'utf8');

    const allUrls = [
        ...BOARD_URLS,
        ideOnlyUrl,
    ];
    const sotConfigText = sotConfigCalls.join(' | ');

    check('IDE link: original settings kept in the backup, also on a rerun', backupText === ideConfig, backupText);
    check('IDE link: only the settings file of the IDE is written', settingCalls.length > 0 && writesIdeFile);
    check(
        'IDE link: boards and downloads of the SoT folder',
        dataDir === path.join(state.root, 'boards') && downloadsDir === path.join(state.root, 'downloads'),
        JSON.stringify([...settings]),
    );
    check('IDE link: sketchbook and libraries in the SoT folder', userDir === state.root);
    check('IDE link: board sources of both in the IDE', boardUrls.join() === allUrls.join(), boardUrls.join());
    check(
        'IDE link: board source of the IDE added to the SoT folder',
        sotConfigText === `config add board_manager.additional_urls ${ideOnlyUrl}`,
        sotConfigText,
    );
};

const cleanDownloadCache = async () => {
    const cli = src('cli/cli.js');
    const cliCalls = [];
    const clean = () => runAsCommand(() => src('setup/sotTools.js').cleanDownloadCache());

    state.root = createTempDir('sot-root-');
    fs.mkdirSync(cli.getDirs().downloads, { recursive: true });
    fs.writeFileSync(path.join(cli.getDirs().downloads, 'avr-gcc.tar.bz2'), 'archive');
    stub(cli, 'runCommand', async (args) => cliCalls.push(args.join(' ')));

    state.answers.push(undefined);
    await clean();

    check('download cache: nothing deleted without "Delete"', cliCalls.length === 0, cliCalls);

    state.answers.push('Delete');
    await clean();

    check('download cache: "Delete" lets arduino-cli clean it', cliCalls.join() === 'cache clean', cliCalls);
};

module.exports = [
    ['let the Arduino IDE use the SoT folder', linkArduinoIde],
    ['clean the download cache', cleanDownloadCache],
];
