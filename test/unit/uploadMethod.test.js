'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, restoreStubs, check, src } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject, removeDir } = require('../support/helpers');


const PLATFORM_TEXT = [
    'name=Test cores',
    'tools.avrdude.upload.pattern="{cmd.path}" -c{upload.protocol}',
    'tools.esptool_py.upload.protocol=serial',
];

// Board properties as "board details" of arduino-cli reports them
const BOARDS = {
    'test:avr:uno': [
        'upload.tool=avrdude',
        'upload.protocol=arduino',
    ],
    'test:avr:attinyx5': ['upload.tool=avrdude'],
    'test:avr:esp32': ['upload.tool=esptool_py'],
    'test:avr:foreign': ['upload.tool=arduino:avrdude'],
};

const createBoardDetails = () => {
    const detailsByBoard = new Map();

    for (const [fqbn, buildProperties] of Object.entries(BOARDS)) {
        detailsByBoard.set(fqbn, {
            version: '1.0.0',
            build_properties: buildProperties,
        });
    }

    return detailsByBoard;
};

const createPlatform = () => {
    const root = createTempDir('sot-upload-');
    const platformDir = path.join(root, 'boards', 'packages', 'test', 'hardware', 'avr', '1.0.0');
    const detailsByBoard = createBoardDetails();

    fs.mkdirSync(platformDir, { recursive: true });
    fs.writeFileSync(path.join(platformDir, 'platform.txt'), PLATFORM_TEXT.join('\n'));
    state.root = root;

    stub(src('board/boardData.js'), 'loadBoardDetails', async (project) => {
        return detailsByBoard.get(project.config.board);
    });

    return root;
};

const needsProgrammer = async (board) => {
    const dir = createProjectDir({ board });
    const needs = await src('board/uploadMethod.js').needsProgrammerForUpload(openProject(dir));

    removeDir(dir);

    return needs;
};

const programmerOnlyForBoardsWithoutBootloader = async () => {
    const root = createPlatform();

    check('board with upload protocol (Uno): normal upload', !await needsProgrammer('test:avr:uno'));
    check('no protocol anywhere (ATtiny85 no bootloader): programmer', await needsProgrammer('test:avr:attinyx5'));
    check('protocol from the tool in platform.txt (ESP32): normal upload', !await needsProgrammer('test:avr:esp32'));
    check('tool of another package: normal upload', !await needsProgrammer('test:avr:foreign'));

    removeDir(root);
};

const uploadUsesProgrammerWhenNeeded = async () => {
    const root = createPlatform();
    const dir = createProjectDir({
        board: 'test:avr:attinyx5',
        port: 'COM3',
        programmer: 'arduinoasisp',
    });
    const cliCalls = [];
    const arduinoAsIsp = {
        id: 'arduinoasisp',
        name: 'Arduino as ISP',
    };

    stub(src('board/boardData.js'), 'loadProgrammers', async () => [arduinoAsIsp]);
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        cliCalls.push(args);
        return true;
    });

    const { build } = src('build/build.js');

    await build(openProject(dir));
    await build(openProject(dir), { upload: true });

    const [compileArgs, uploadArgs] = cliCalls;
    const uploadProgrammer = uploadArgs[uploadArgs.indexOf('-P') + 1];

    check('compile only: no programmer', !compileArgs.includes('-P'), compileArgs.join(' '));
    check('upload without bootloader: -P arduinoasisp', uploadProgrammer === 'arduinoasisp', uploadArgs.join(' '));

    removeDir(dir);
    removeDir(root);
};

const askedOncePerBoard = async () => {
    const root = createPlatform();
    const platformReads = [];
    const detailCalls = [];
    const { readFileSync } = fs;
    const { needsProgrammerForUpload } = src('board/uploadMethod.js');
    const attinyProject = openProject(createProjectDir({ board: 'test:avr:attinyx5' }));
    const missingProject = openProject(createProjectDir({ board: 'missing:avr:board' }));

    stub(fs, 'readFileSync', (file, ...options) => {
        if (String(file).endsWith('platform.txt')) {
            platformReads.push(file);
        }

        return readFileSync(file, ...options);
    });

    await needsProgrammerForUpload(attinyProject);
    await needsProgrammerForUpload(attinyProject);

    check('same board again: platform.txt is read only once', platformReads.length === 1, platformReads.length);

    restoreStubs();
    stub(src('cli/cli.js'), 'runJson', async (args) => {
        detailCalls.push(args.join(' '));
        throw new Error('Error getting board details: board not found');
    });

    await needsProgrammerForUpload(missingProject);
    await needsProgrammerForUpload(missingProject);

    check('board that is not installed: arduino-cli is asked once, not on every refresh', detailCalls.length === 1, detailCalls.join(' | '));

    removeDir(root);
};

module.exports = [
    ['programmer only for boards without bootloader', programmerOnlyForBoardsWithoutBootloader],
    ['upload method is read once per board', askedOncePerBoard],
    ['upload uses the programmer when needed', uploadUsesProgrammerWhenNeeded],
];
