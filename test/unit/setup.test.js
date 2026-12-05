'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { catchError, createTempDir, runAsCommand } = require('../support/helpers');

const BOARD_URL = 'https://example.com/boards/package_example_index.json';
// [version, system, architecture, expected archive name]
const ARCHIVE_CASES = [
    ['1.4.1', 'win32', 'x64', 'arduino-cli_1.4.1_Windows_64bit.zip'],
    ['1.4.1', 'win32', 'arm64', 'arduino-cli_1.4.1_Windows_64bit.zip'],
    ['1.4.1', 'darwin', 'arm64', 'arduino-cli_1.4.1_macOS_ARM64.tar.gz'],
    ['1.4.1', 'linux', 'x64', 'arduino-cli_1.4.1_Linux_64bit.tar.gz'],
    ['1.6.0', 'linux', 'arm64', 'arduino-cli_1.6.0_Linux_ARM64.tar.gz'],
    ['1.6.0', 'linux', 'arm', 'arduino-cli_1.6.0_Linux_ARMv7.tar.gz'],
    ['1.6.0', 'linux', 'ia32', 'arduino-cli_1.6.0_Linux_32bit.tar.gz'],
    ['1.6.0', 'win32', 'ia32', 'arduino-cli_1.6.0_Windows_32bit.zip'],
];


// arduino-cli is replaced by a fake that keeps the board URLs in arduino-cli.yaml like the real one
const startBoardUrlFake = () => {
    state.root = createTempDir('sot-root-');

    const configFile = path.join(state.root, 'arduino-cli.yaml');
    const boardsDir = path.join(state.root, 'boards');
    const fake = {
        calls: [],
        urls: [],
        isReachable: true,
    };

    const writeConfig = () => {
        const urlLines = fake.urls.map((url) => `    - ${url}`);

        fs.writeFileSync(configFile, ['board_manager:', '  additional_urls:', ...urlLines].join('\n'));
    };

    const loadIndexes = () => {
        if (!fake.isReachable) {
            throw new Error('Error updating index: 404 Not Found');
        }

        fs.mkdirSync(boardsDir, { recursive: true });

        for (const url of fake.urls) {
            fs.writeFileSync(path.join(boardsDir, path.basename(url)), '{}');
        }
    };

    const commands = {
        'config add': (url) => {
            fake.urls = [...new Set([...fake.urls, url])];
            writeConfig();
        },
        'config remove': (url) => {
            fake.urls = fake.urls.filter((configuredUrl) => configuredUrl !== url);
            writeConfig();
        },
        'core update-index': loadIndexes,
    };

    stub(src('setup/sotSetup.js'), 'ensureSetup', async () => { });
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        const [command, action, , url] = args;

        fake.calls.push(args.join(' '));
        commands[`${command} ${action}`](url);

        return '';
    });

    return fake;
};

const addBoardUrl = async () => {
    const fake = startBoardUrlFake();
    const otherUrl = 'https://example.org/package_other_index.json';
    const addSource = (url) => {
        state.answers.push(url);
        return runAsCommand(() => src('setup/sotTools.js').addBoardUrl());
    };

    state.answers.push(` ${BOARD_URL} `, undefined);
    await runAsCommand(() => src('setup/sotTools.js').addBoardUrl());

    const addedCalls = fake.calls.join(' | ');
    const expectedCalls = `config add board_manager.additional_urls ${BOARD_URL} | core update-index`;

    check('reachable: URL added, index loaded', addedCalls === expectedCalls, addedCalls);

    // arduino-cli names the index after the file of the URL, without one there is nothing to check
    const { validateInput } = state.inputBoxOptions;

    check('input: URL of an index file accepted', validateInput(BOARD_URL) === undefined);
    check('input: URL without file name refused', Boolean(validateInput('https://example.com/')));
    check('input: no URL refused', Boolean(validateInput('package_example_index.json')));

    fake.isReachable = false;
    await addSource(otherUrl);

    check('unreachable new URL: removed again', !fake.urls.includes(otherUrl), fake.urls);

    // The index file of the first try stays, it must not count as loaded
    state.said.length = 0;
    await addSource(BOARD_URL);

    const isErrorShown = state.said.some((text) => text.includes('could not be loaded'));

    check('unreachable, old index file of the same name: error shown', isErrorShown, state.said);
    check('unreachable URL that was configured before: stays', fake.urls.includes(BOARD_URL), fake.urls);
};

const cliArchiveNames = () => {
    const { getArchiveName } = src('setup/cliDownload.js');

    for (const [version, system, architecture, expectedName] of ARCHIVE_CASES) {
        const archiveName = getArchiveName(version, system, architecture);

        check(`download name for ${system} ${architecture}`, archiveName === expectedName, archiveName);
    }

    const unknownArchitecture = () => getArchiveName('1.6.0', 'linux', 's390x');
    const error = catchError(unknownArchitecture);
    const namesProcessor = Boolean(error?.message.includes('s390x'));

    check('unknown processor: clear error instead of the 64-bit archive', namesProcessor, error?.message);
};

const cliDownloadChecksum = async () => {
    const cliDownload = src('setup/cliDownload.js');
    const archiveName = cliDownload.getArchiveName('9.9.9');
    const archiveContent = Buffer.from('arduino-cli archive');
    const server = { checksum: crypto.createHash('sha256').update(archiveContent).digest('hex') };

    stub(global, 'fetch', async () => {
        return {
            ok: true,
            arrayBuffer: async () => archiveContent,
            text: async () => `aaaa  other_file.zip\n${server.checksum}  ${archiveName}\n`,
        };
    });

    const download = await cliDownload.downloadArchive('9.9.9');

    check('matching checksum: archive is used', download.content.equals(archiveContent));

    server.checksum = 'f'.repeat(64);

    const error = await cliDownload.downloadArchive('9.9.9').catch((downloadError) => downloadError);

    check('wrong checksum: archive is refused', error?.message?.includes('checksum'), error?.message);
};

const legacyBoardUrls = () => {
    const homeDir = createTempDir('sot-home-');

    ['LOCALAPPDATA', 'USERPROFILE', 'HOME'].forEach((name) => stub(process.env, name, homeDir));

    // Where IDE 1.8 keeps its data differs between the systems (Arduino15, ~/.arduino15, ~/Library/Arduino15)
    const [{ dataDir: ide1DataDir }] = src('ide/arduinoIde.js').getIdeLocations().ide1Installations;
    const legacyConfigFile = path.join(ide1DataDir, 'arduino-cli.yaml');
    const legacyYaml = [
        'board_manager:',
        '  additional_urls:',
        '    - http://example.com/package_one_index.json',
        '    - https://example.com/package_two_index.json',
        'daemon:',
        '  port: "50051"',
    ];

    // Arduino IDE 1.8 keeps its board sources in preferences.txt, separated by commas
    const ide1Urls = [
        'https://example.com/package_four_index.json',
        'http://example.com/package_one_index.json',
    ];
    const ide1Preferences = [
        'board=uno',
        `boardsmanager.additional.urls=${ide1Urls.join(',')}`,
        'sketchbook.path=C:\\Users\\me\\Documents\\Arduino',
    ];

    state.root = homeDir;
    state.oldExtensionUrls = 'https://example.com/package_two_index.json, https://example.com/package_three_index.json';
    fs.mkdirSync(path.dirname(legacyConfigFile), { recursive: true });
    fs.writeFileSync(legacyConfigFile, legacyYaml.join('\n'));
    fs.writeFileSync(path.join(path.dirname(legacyConfigFile), 'preferences.txt'), ide1Preferences.join('\n'));

    src('setup/cliConfig.js').writeDefaultCliConfig();

    const writtenYaml = fs.readFileSync(path.join(homeDir, 'arduino-cli.yaml'), 'utf8');
    const writtenUrls = writtenYaml.match(/https?:\S+/g) ?? [];
    const expectedNames = [
        'one',
        'two',
        'four',
        'three',
    ];
    const expectedUrls = expectedNames.map((name) => `https://example.com/package_${name}_index.json`);

    // http becomes https, duplicates once, IDE 1.8 and old setting given as text
    check('old sources taken over', writtenUrls.join() === expectedUrls.join(), writtenUrls);
    check('no folder paths in the new configuration', !writtenYaml.includes(homeDir));
};

const testedCliVersion = () => {
    const { TESTED_CLI_VERSION, isTestedMajorVersion, getCliVersionAdvice } = src('setup/cliInstaller.js');
    const [testedMajor] = TESTED_CLI_VERSION.split('.');
    const nextMajor = `${Number(testedMajor) + 1}.0.0`;
    const adviceText = [
        `${testedMajor}.0.0-alpha`,
        TESTED_CLI_VERSION,
        `${testedMajor}.99.0`,
        nextMajor,
        '',
    ].map(getCliVersionAdvice).join();

    const isMajorChecked = isTestedMajorVersion(`${testedMajor}.99.0`) && !isTestedMajorVersion(nextMajor);

    check('same major version is compatible, another one not', isMajorChecked);
    // Older: offer the tested one, tested/newer/unknown: nothing, other major: warning
    check('advice per version', adviceText === 'outdated,ok,ok,untested,ok', adviceText);
};

const cliTerminal = () => {
    const toolDirs = [
        createTempDir('sot-system-'),
        createTempDir('sot-tools-'),
    ];
    const systemPath = toolDirs.join(path.delimiter);
    const projectDir = createTempDir('sot-project-');

    state.root = createTempDir('sot-root-');
    stub(src('cli/cli.js'), 'getCliEnv', () => ({ Path: systemPath }));
    src('setup/sotTools.js').openCliTerminal(projectDir);

    const { env, cwd } = state.terminals[0].options;
    const cliDir = path.dirname(src('cli/cli.js').getDirs().cli);
    const isCliFirstInPath = env.Path === `${cliDir}${path.delimiter}${systemPath}` && !('PATH' in env);

    check('CLI terminal: arduino-cli first in the existing Path, no second PATH', isCliFirstInPath, env);
    check('CLI terminal: opens in the project folder', cwd === projectDir);

    // A path in the command would break on ", $ or ` depending on the shell, the variable needs no quoting
    const [sentCommand] = state.terminals[0].sentTexts;
    const configFile = src('cli/cli.js').getDirs().config;

    check('CLI terminal: every command uses the SoT configuration', env.ARDUINO_CONFIG_FILE === configFile, env);
    check('CLI terminal: no path in the command', sentCommand === 'arduino-cli config dump', sentCommand);
};

// The setting can be typed by hand, arduino-cli needs an absolute folder
const sotFolderTypedByHand = () => {
    const homeDir = createTempDir('sot-home-');
    const { getRoot } = src('cli/cli.js');
    const sotDir = path.join(homeDir, 'ArduinoSoT');
    const absoluteDir = path.join(createTempDir('sot-root-'), 'SoT');

    ['USERPROFILE', 'HOME'].forEach((name) => stub(process.env, name, homeDir));

    state.root = `~${path.sep}ArduinoSoT`;
    check('"~" is the home folder', getRoot() === sotDir, getRoot());

    state.root = 'ArduinoSoT';
    check('relative path: inside the home folder', getRoot() === sotDir, getRoot());

    state.root = absoluteDir;
    check('absolute path stays', getRoot() === absoluteDir, getRoot());

    state.root = '';
    check('not set: empty', getRoot() === '', getRoot());
};

module.exports = [
    ['add board source', addBoardUrl],
    ['SoT folder typed by hand', sotFolderTypedByHand],
    ['CLI terminal', cliTerminal],
    ['tested arduino-cli version', testedCliVersion],
    ['arduino-cli download names', cliArchiveNames],
    ['arduino-cli download is checked', cliDownloadChecksum],
    ['board sources from old installations', legacyBoardUrls],
];
