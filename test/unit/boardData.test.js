'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createTempDir } = require('../support/helpers');

const UNO_LIST = {
    boards: [
        {
            fqbn: 'arduino:avr:uno',
            name: 'Arduino Uno',
        },
    ],
};


const folderChangeWhileReadingNames = async () => {
    const boardData = src('board/boardData.js');
    const context = createContext();

    state.root = 'C:\\first-sot';
    stub(src('cli/cli.js'), 'runJson', async () => {
        state.root = 'C:\\second-sot';
        return UNO_LIST;
    });

    boardData.initBoardData(context.globalState);
    await boardData.loadAllBoards();

    const savedNames = context.globalState.get('cache.boardNames');

    check('folder changed while reading: the names are not saved for the new folder', savedNames === undefined);
    check('folder changed while reading: the names of the old folder are not shown', boardData.getBoardName('arduino:avr:uno') === 'arduino:avr:uno');
};

const queriesWaitForCatalogUpdate = async () => {
    const cli = src('cli/cli.js');
    const events = [];
    const catalogSignals = [];
    const detailsArgs = [
        'board',
        'details',
    ];

    state.root = createTempDir('sot-root-');

    const catalogUpdate = src('cli/cliLock.js').runInBackground('libraries', () => {
        return new Promise((resolve) => {
            catalogSignals.push(resolve);
        });
    });
    const query = cli.runJson(detailsArgs).catch(() => {
        events.push('query done');
    });

    await new Promise((resolve) => setTimeout(resolve, 10));
    events.push('catalog done');
    catalogSignals.shift()();
    await Promise.all([
        catalogUpdate,
        query,
    ]);

    check(
        'arduino-cli queries wait until the catalog update is done',
        events.join() === 'catalog done,query done',
        events.join(),
    );
};

const failedDetailsAreReadAgain = async () => {
    const boardData = src('board/boardData.js');
    const project = { config: { board: 'arduino:avr:mega' } };
    const context = createContext();

    state.root = 'C:\sot';
    await context.globalState.update('cache.boardNames', {
        root: state.root,
        names: [
            ['arduino:avr:mega', 'Arduino Mega'],
        ],
    });
    boardData.initBoardData(context.globalState);
    const cliAnswers = [
        Promise.reject(new Error('arduino-cli is busy')),
        Promise.resolve({ config_options: [{ option: 'cpu' }] }),
    ];

    stub(src('cli/cli.js'), 'runJson', () => cliAnswers.shift());

    const firstError = await boardData.loadBoardOptions(project).catch((error) => error.message);
    const boardOptions = await boardData.loadBoardOptions(project);

    check('board details: the error is shown', firstError === 'arduino-cli is busy', firstError);
    check('board details: read again after an error', boardOptions.length === 1, JSON.stringify(boardOptions));
};

module.exports = [
    ['SoT folder changed while the board names load', folderChangeWhileReadingNames],
    ['queries wait for the catalog update', queriesWaitForCatalogUpdate],
    ['failed board details are read again', failedDetailsAreReadAgain],
];
