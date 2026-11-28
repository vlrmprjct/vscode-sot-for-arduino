'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');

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

const detailsWaitForCatalogUpdate = async () => {
    const cli = src('cli/cli.js');
    const boardData = src('board/boardData.js');
    const events = [];
    const catalogSignals = [];

    stub(cli, 'runJson', async (args) => {
        events.push(args.join(' '));
        return {};
    });

    const catalogUpdate = cli.runInBackground('libraries', () => {
        return new Promise((resolve) => {
            catalogSignals.push(resolve);
        });
    });
    const details = boardData.loadBoardDetails({ config: { board: 'arduino:avr:uno' } });

    await new Promise((resolve) => setTimeout(resolve, 10));
    events.push('catalog done');
    catalogSignals.shift()();
    await Promise.all([
        catalogUpdate,
        details,
    ]);

    check(
        'board details wait until the catalog update is done',
        events.join() === 'catalog done,board details -b arduino:avr:uno',
        events.join(),
    );
};

module.exports = [
    ['SoT folder changed while the board names load', folderChangeWhileReadingNames],
    ['board details wait for the catalog update', detailsWaitForCatalogUpdate],
];
