'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, runAsCommand } = require('../support/helpers');

const BOARD_URL = 'https://example.com/boards/package_example_index.json';
// [version, system, architecture, expected archive name]
const ARCHIVE_CASES = [
    ['1.4.1', 'win32', 'x64', 'arduino-cli_1.4.1_Windows_64bit.zip'],
    ['1.4.1', 'win32', 'arm64', 'arduino-cli_1.4.1_Windows_64bit.zip'],
    ['1.4.1', 'darwin', 'arm64', 'arduino-cli_1.4.1_macOS_ARM64.tar.gz'],
    ['1.4.1', 'linux', 'x64', 'arduino-cli_1.4.1_Linux_64bit.tar.gz'],
];


const addBoardUrl = async () => {
    state.root = createTempDir('sot-root-');

    const indexFile = path.join(state.root, 'boards', 'package_example_index.json');
    const cliCalls = [];
    const server = { isReachable: true };
    const addSource = () => runAsCommand(() => src('setup/sotTools.js').addBoardUrl());

    stub(src('setup/sotSetup.js'), 'ensureSetup', async () => { });
    stub(src('cli/cli.js'), 'runCommand', async (args) => {
        const isIndexUpdate = args.join(' ') === 'core update-index';

        cliCalls.push(args.join(' '));

        if (isIndexUpdate && !server.isReachable) {
            throw new Error('Error updating index: 404 Not Found');
        }

        if (isIndexUpdate) {
            fs.mkdirSync(path.dirname(indexFile), { recursive: true });
            fs.writeFileSync(indexFile, '{}');
        }

        return '';
    });

    state.answers.push(` ${BOARD_URL} `, undefined);
    await addSource();

    const addedCalls = cliCalls.join(' | ');
    const expectedCalls = `config add board_manager.additional_urls ${BOARD_URL} | core update-index`;

    check('reachable: URL added, index loaded', addedCalls === expectedCalls, addedCalls);

    // The index file of the first try stays, it must not count as loaded
    cliCalls.length = 0;
    server.isReachable = false;
    state.answers.push(BOARD_URL);
    await addSource();

    const isRemoved = cliCalls.at(-1) === `config remove board_manager.additional_urls ${BOARD_URL}`;

    check('unreachable, old index file of the same name: URL removed again', isRemoved, cliCalls);
};

const cliArchiveNames = () => {
    const { getArchiveName } = src('setup/cliDownload.js');

    for (const [version, system, architecture, expectedName] of ARCHIVE_CASES) {
        const archiveName = getArchiveName(version, system, architecture);

        check(`download name for ${system} ${architecture}`, archiveName === expectedName, archiveName);
    }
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
    ['LOCALAPPDATA', 'USERPROFILE', 'HOME'].forEach((name) => stub(process.env, name, homeDir));
    fs.mkdirSync(path.dirname(legacyConfigFile), { recursive: true });
    fs.writeFileSync(legacyConfigFile, legacyYaml.join('\n'));

    src('setup/cliConfig.js').writeDefaultCliConfig();

    const writtenYaml = fs.readFileSync(path.join(homeDir, 'arduino-cli.yaml'), 'utf8');
    const writtenUrls = writtenYaml.match(/https?:\S+/g) ?? [];
    const expectedUrls = ['one', 'two', 'three'].map((name) => `https://example.com/package_${name}_index.json`);

    // http becomes https, duplicates once, old setting given as text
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
    const systemPath = ['C:\\Windows', 'C:\\Tools'].join(path.delimiter);

    state.root = 'C:\\sot';
    stub(src('cli/cli.js'), 'getCliEnv', () => ({ Path: systemPath }));
    src('setup/sotTools.js').openCliTerminal('C:\\project');

    const { env, cwd } = state.terminals[0].options;
    const cliDir = path.dirname(src('cli/cli.js').getDirs().cli);
    const isCliFirstInPath = env.Path === `${cliDir}${path.delimiter}${systemPath}` && !('PATH' in env);

    check('CLI terminal: arduino-cli first in the existing Path, no second PATH', isCliFirstInPath, env);
    check('CLI terminal: opens in the project folder', cwd === 'C:\\project');
};

module.exports = [
    ['add board source', addBoardUrl],
    ['CLI terminal', cliTerminal],
    ['tested arduino-cli version', testedCliVersion],
    ['arduino-cli download names', cliArchiveNames],
    ['arduino-cli download is checked', cliDownloadChecksum],
    ['board sources from old installations', legacyBoardUrls],
];
