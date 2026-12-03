'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, restoreStubs, check, src, restartExtension, createContext } = require('../support/toolkit');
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

// Shortened answer of "arduino-cli board listall --format json" with ATTinyCore installed
const ATTINY_BOARD_LIST = {
    boards: [
        {
            fqbn: 'test:avr:attinyx5',
            name: 'ATtiny25/45/85 (No bootloader)',
        },
    ],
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

const startWithSavedBoardNames = (context, detailCalls) => {
    const boardData = src('board/boardData.js');

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        const command = args.join(' ');

        detailCalls.push(command);

        return command.startsWith('board listall') ? ATTINY_BOARD_LIST : createBoardDetails().get('test:avr:attinyx5');
    });
    boardData.initBoardData(context.globalState);

    return boardData;
};

const answerSurvivesRestart = async () => {
    const root = createPlatform();
    const cliFile = src('cli/cli.js').getDirs().cli;
    const context = createContext();
    const detailCalls = [];
    const savedNames = {
        root,
        names: [
            ['test:avr:attinyx5', 'ATtiny25/45/85 (No bootloader)'],
        ],
    };

    fs.mkdirSync(path.dirname(cliFile), { recursive: true });
    fs.writeFileSync(cliFile, '');
    await context.globalState.update('cache.boardNames', savedNames);
    restoreStubs();
    startWithSavedBoardNames(context, detailCalls);

    const firstAnswer = await needsProgrammer('test:avr:attinyx5');

    restartExtension();

    const boardData = startWithSavedBoardNames(context, detailCalls);
    const answerAfterRestart = await needsProgrammer('test:avr:attinyx5');

    const isReadFromDetails = firstAnswer && detailCalls.length === 1;
    const isKeptAfterRestart = answerAfterRestart && detailCalls.length === 1;

    check('first time: answer read from the board details', isReadFromDetails, detailCalls.join(' | '));
    check('after a restart: same answer without arduino-cli', isKeptAfterRestart, detailCalls.join(' | '));

    await boardData.loadBoardNames({ forceReload: true });
    await needsProgrammer('test:avr:attinyx5');

    const isAskedAgain = detailCalls.join(' | ').endsWith('board listall | board details -b test:avr:attinyx5');

    check('board names read again (installation): board details asked again', isAskedAgain, detailCalls.join(' | '));

    removeDir(root);
};

const failedDetailsAreNotSaved = async () => {
    const root = createPlatform();
    const context = createContext();
    const savedNames = {
        root,
        names: [
            ['test:avr:attinyx5', 'ATtiny25/45/85 (No bootloader)'],
        ],
    };
    const cliAnswers = [
        Promise.reject(new Error('arduino-cli is busy')),
        Promise.resolve(createBoardDetails().get('test:avr:attinyx5')),
    ];

    await context.globalState.update('cache.boardNames', savedNames);
    restoreStubs();
    stub(src('cli/cli.js'), 'runJson', () => cliAnswers.shift());
    src('board/boardData.js').initBoardData(context.globalState);

    const answerWhileBusy = await needsProgrammer('test:avr:attinyx5');
    const { needsProgrammer: savedWhileBusy } = context.globalState.get('cache.boardNames');
    const answerLater = await needsProgrammer('test:avr:attinyx5');
    const { needsProgrammer: savedLater } = context.globalState.get('cache.boardNames');

    check('arduino-cli busy: normal upload offered, nothing saved', !answerWhileBusy && savedWhileBusy === undefined);
    check('asked again later: programmer, answer saved', answerLater && savedLater.join() === 'test:avr:attinyx5,true');

    removeDir(root);
};

module.exports = [
    ['programmer only for boards without bootloader', programmerOnlyForBoardsWithoutBootloader],
    ['upload method is read once per board', askedOncePerBoard],
    ['upload uses the programmer when needed', uploadUsesProgrammerWhenNeeded],
    ['upload method is kept across restarts', answerSurvivesRestart],
    ['upload method is not saved after a failure', failedDetailsAreNotSaved],
];
