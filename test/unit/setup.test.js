'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, removeDir, runAsCommand } = require('../support/helpers');

const BOARD_URL = 'https://example.com/boards/package_example_index.json';


const addBoardUrl = async () => {
    state.root = createTempDir('sot-root-');

    const indexFile = path.join(state.root, 'boards', 'package_example_index.json');
    const cliCalls = [];
    const server = { isReachable: true };

    stub(src('setup/sotSetup.js'), 'ensureSetup', async () => { });

    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        cliCalls.push(args.join(' '));

        const isIndexUpdate = args.join(' ') === 'core update-index';

        if (isIndexUpdate && !server.isReachable) {
            throw new Error('Error updating index: 404 Not Found');
        }

        if (isIndexUpdate) {
            fs.mkdirSync(path.dirname(indexFile), { recursive: true });
            fs.writeFileSync(indexFile, '{}');
        }

        return '';
    });

    const addSource = () => {
        return runAsCommand(() => src('setup/sotTools.js').addBoardUrl());
    };

    state.answers.push(` ${BOARD_URL} `, undefined);
    await addSource();

    const { validateInput } = state.inputBoxOptions;

    check(
        'reachable: URL added, index loaded',
        cliCalls.join(' | ') === `config add board_manager.additional_urls ${BOARD_URL} | core update-index`,
        cliCalls.join(' | '),
    );
    check('reachable: offers the search', state.said.includes('Board source added. Search for its board package now?'));
    check('input accepts only URLs', !validateInput(BOARD_URL) && Boolean(validateInput('esp32')));

    removeDir(state.root);
    cliCalls.length = 0;
    state.said.length = 0;
    server.isReachable = false;

    state.answers.push(BOARD_URL);
    await addSource();

    check(
        'unreachable: URL removed again',
        cliCalls.at(-1) === `config remove board_manager.additional_urls ${BOARD_URL}`,
        cliCalls.join(' | '),
    );
    check(
        'unreachable: error with the reason',
        state.said.some((message) => message.startsWith('ERROR') && message.includes('404 Not Found')),
        state.said.join(' | '),
    );
};

const cliArchiveNames = () => {
    const { getArchiveName } = src('setup/cliDownload.js');

    const archiveNames = [
        getArchiveName('1.4.1', 'win32', 'x64'),
        getArchiveName('1.4.1', 'win32', 'arm64'),
        getArchiveName('1.4.1', 'darwin', 'arm64'),
        getArchiveName('1.4.1', 'linux', 'x64'),
    ];

    const expectedNames = [
        'arduino-cli_1.4.1_Windows_64bit.zip',
        'arduino-cli_1.4.1_Windows_64bit.zip',
        'arduino-cli_1.4.1_macOS_ARM64.tar.gz',
        'arduino-cli_1.4.1_Linux_64bit.tar.gz',
    ];

    const archiveText = archiveNames.join();

    check('download names for Windows, Mac and Linux', archiveText === expectedNames.join(), archiveText);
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
    const changedVariables = [
        'LOCALAPPDATA',
        'USERPROFILE',
        'HOME',
    ];
    const originalValues = changedVariables.map((name) => [
        name,
        process.env[name],
    ]);
    const legacyConfigFile = path.join(homeDir, 'Arduino15', 'arduino-cli.yaml');
    const legacyYaml = [
        'board_manager:',
        '  additional_urls:',
        '    - http://example.com/package_one_index.json',
        '    - https://example.com/package_two_index.json',
        'daemon:',
        '  port: "50051"',
    ];

    state.root = homeDir;
    state.oldExtensionUrls = 'https://example.com/package_two_index.json, https://example.com/package_three_index.json';
    for (const name of changedVariables) {
        process.env[name] = homeDir;
    }

    fs.mkdirSync(path.dirname(legacyConfigFile), { recursive: true });
    fs.writeFileSync(legacyConfigFile, legacyYaml.join('\n'));

    try {
        src('setup/cliConfig.js').writeDefaultCliConfig();
    } finally {
        restoreVariables(originalValues);
    }

    const writtenYaml = fs.readFileSync(path.join(homeDir, 'arduino-cli.yaml'), 'utf8');
    const writtenUrls = writtenYaml.match(/https?:\S+/g) ?? [];
    const packageNames = [
        'one',
        'two',
        'three',
    ];
    const expectedUrls = packageNames.map((name) => `https://example.com/package_${name}_index.json`);

    check(
        'old sources taken over: http becomes https, duplicates once, old setting as text',
        writtenUrls.join() === expectedUrls.join(),
        writtenUrls.join(' | '),
    );
    check('no folder paths in the new configuration', !writtenYaml.includes(homeDir));

    removeDir(homeDir);
};

// A variable that did not exist before has to be deleted, assigning undefined would store the text "undefined"
const restoreVariables = (originalValues) => {
    for (const [name, value] of originalValues) {
        if (value === undefined) {
            delete process.env[name];
        } else {
            process.env[name] = value;
        }
    }
};

const testedCliVersion = async () => {
    const cliInstaller = src('setup/cliInstaller.js');
    const { TESTED_CLI_VERSION, createVersionChoices, isTestedMajorVersion } = cliInstaller;

    const newerChoices = createVersionChoices(TESTED_CLI_VERSION, '9.9.9');
    const newerLabels = newerChoices.map((choice) => `${choice.label} ${choice.detail ?? ''}`.trim()).join(' | ');
    const sameChoices = createVersionChoices('', TESTED_CLI_VERSION);

    check(
        'choice: tested version first and marked as installed, newer one as not tested',
        newerLabels === `${TESTED_CLI_VERSION} installed | 9.9.9`,
        newerLabels,
    );
    check('choice: only one entry when the latest is the tested version', sameChoices.length === 1);

    const [testedMajor] = TESTED_CLI_VERSION.split('.');
    const isSameMajorAccepted = isTestedMajorVersion(`${testedMajor}.99.0`);
    const isOtherMajorRejected = !isTestedMajorVersion(`${Number(testedMajor) + 1}.0.0`);

    check('same major version counts as compatible, another one does not', isSameMajorAccepted && isOtherMajorRejected);

    const { getCliVersionAdvice } = cliInstaller;
    const adviceByVersion = {
        older: getCliVersionAdvice(`${testedMajor}.0.0-alpha`),
        tested: getCliVersionAdvice(TESTED_CLI_VERSION),
        newerMinor: getCliVersionAdvice(`${testedMajor}.99.0`),
        otherMajor: getCliVersionAdvice(`${Number(testedMajor) + 1}.0.0`),
        unknown: getCliVersionAdvice(''),
    };
    const adviceText = Object.values(adviceByVersion).join();

    check(
        'advice: older → offer the tested one, tested/newer/unknown → nothing, other major → warning',
        adviceText === 'outdated,ok,ok,untested,ok',
        adviceText,
    );
};

const cliTerminal = () => {
    const systemDirs = [
        'C:\\Windows',
        'C:\\Tools',
    ];
    const systemPath = systemDirs.join(path.delimiter);

    state.root = 'C:\\sot';
    stub(src('cli/cli.js'), 'getCliEnv', () => {
        return { Path: systemPath };
    });

    src('setup/sotTools.js').openCliTerminal('C:\\project');

    const [terminal] = state.terminals;
    const { env, cwd } = terminal.options;
    const [firstCommand] = terminal.sentTexts;
    const cliDir = path.dirname(src('cli/cli.js').getDirs().cli);
    const isCliFirstInPath = env.Path === `${cliDir}${path.delimiter}${systemPath}` && !('PATH' in env);

    check('CLI terminal: arduino-cli first in the existing Path, no second PATH', isCliFirstInPath, JSON.stringify(env));
    check('CLI terminal: opens in the project folder', cwd === 'C:\\project');
    check('CLI terminal: shows the SoT configuration', firstCommand?.includes('config dump'), firstCommand);
};

const failedBasicSetupResetsViews = async () => {
    const sotSetup = src('setup/sotSetup.js');
    const setupEvents = [];

    stub(src('cli/cli.js'), 'runWithProgress', async () => false);
    sotSetup.onDidSetup(() => setupEvents.push('setup done'));

    const message = await sotSetup.installBasicPackages().catch((error) => error.message);

    check('failed basic setup: error shown', Boolean(message), String(message));
    check('failed basic setup: views are reset anyway', setupEvents.length === 1, setupEvents.join());
};

module.exports = [
    ['add board source', addBoardUrl],
    ['CLI terminal', cliTerminal],
    ['tested arduino-cli version', testedCliVersion],
    ['arduino-cli download names', cliArchiveNames],
    ['arduino-cli download is checked', cliDownloadChecksum],
    ['board sources from old installations', legacyBoardUrls],
    ['failed basic setup resets the views', failedBasicSetupResetsViews],
];
