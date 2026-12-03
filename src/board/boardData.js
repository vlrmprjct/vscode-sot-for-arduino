'use strict';

const vscode = require('vscode');
const fs = require('fs');
const cli = require('../cli/cli');
const portWatcher = require('./portWatcher');
const { showNotificationProgress } = require('../common/commandFlow');

const { l10n } = vscode;

const NAMES_STORAGE_KEY = 'cache.boardNames';
const LIST_ALL_ARGS = [
    'board',
    'listall',
];

let boardNames = new Map();
let boardNamesRoot = '';
let needsProgrammerByFqbn = new Map();
let globalStorage = null;
let lastDetectedPorts = [];
const boardDetailsCache = new Map();
const boardNamesChanged = new vscode.EventEmitter();


const initBoardData = (globalState) => {
    globalStorage = globalState;
    loadBoardNames();
};

const loadBoardNames = async ({ forceReload = false } = {}) => {
    if (!cli.getRoot()) {
        return;
    }

    const savedNames = globalStorage.get(NAMES_STORAGE_KEY);
    const isSavedForThisRoot = savedNames?.root === cli.getRoot();

    const canUseSavedNames = isSavedForThisRoot && !forceReload;

    if (canUseSavedNames) {
        boardNames = new Map(savedNames.names);
        boardNamesRoot = savedNames.root;
        needsProgrammerByFqbn = new Map(savedNames.needsProgrammer);
        boardNamesChanged.fire();
        return;
    }

    const isCliInstalled = fs.existsSync(cli.getDirs().cli);

    if (isCliInstalled) {
        await readBoardNamesFromCli();
    }
};

const readBoardNamesFromCli = async () => {
    try {
        await loadInstalledBoards();
    } catch (error) {
        cli.output.appendLine(l10n.t('Board names: {0}', error.message));
    }
};

const loadInstalledBoards = async () => {
    const root = cli.getRoot();
    const boardList = await cli.runJson(LIST_ALL_ARGS);
    const isFolderUnchanged = root === cli.getRoot();

    if (isFolderUnchanged) {
        updateInstalledBoards(boardList, root);
    }
};

const updateInstalledBoards = (boardList, root) => {
    const boards = boardList.boards ?? [];

    boardNames = new Map(boards.map((board) => [
        board.fqbn,
        board.name,
    ]));
    boardNamesRoot = root;
    needsProgrammerByFqbn = new Map();
    boardDetailsCache.clear();

    saveBoardData();
    boardNamesChanged.fire();
};

const saveBoardData = () => {
    globalStorage.update(NAMES_STORAGE_KEY, {
        root: boardNamesRoot,
        names: [...boardNames],
        needsProgrammer: [...needsProgrammerByFqbn],
    });
};

const getBoardName = (fqbn) => {
    return boardNames.get(fqbn) ?? fqbn;
};

const getSavedNeedsProgrammer = (fqbn) => {
    return needsProgrammerByFqbn.get(fqbn);
};

const rememberNeedsProgrammer = (fqbn, needsProgrammer) => {
    needsProgrammerByFqbn.set(fqbn, needsProgrammer);

    if (boardNames.has(fqbn)) {
        saveBoardData();
    }
};

const reloadBoardData = () => {
    return showNotificationProgress(l10n.t('Reading board data'), () => loadBoardNames({ forceReload: true }));
};

const getCachedBoards = () => {
    return [...boardNames].map(([fqbn, name]) => {
        return {
            fqbn,
            name,
        };
    });
};

const loadAllBoards = async () => {
    if (boardNames.size === 0) {
        await loadInstalledBoards();
    }

    return getCachedBoards();
};

const getLastDetectedPorts = () => {
    return portWatcher.getPorts() ?? lastDetectedPorts;
};

// Without a running watcher (no project, installation) the discoveries have to run once
const detectPorts = async () => {
    const watchedPorts = await portWatcher.loadPorts();

    if (watchedPorts) {
        return watchedPorts;
    }

    const boardList = await cli.runJson([
        'board',
        'list',
    ]);

    lastDetectedPorts = boardList.detected_ports ?? [];

    return lastDetectedPorts;
};

const loadBoardDetails = (project) => {
    const { board: fqbn } = project.config;

    if (!boardDetailsCache.has(fqbn)) {
        const details = readBoardDetails(fqbn);

        boardDetailsCache.set(fqbn, details);
        details.catch(() => forgetFailedDetails(fqbn, details));
    }

    return boardDetailsCache.get(fqbn);
};

// Only an installed board fails for a while (arduino-cli busy). A missing one stays missing
// until an installation reloads the board names, which empties this cache.
const forgetFailedDetails = (fqbn, details) => {
    const isStillCached = boardDetailsCache.get(fqbn) === details;
    const isInstalledBoard = boardNames.has(fqbn);

    if (isStillCached && isInstalledBoard) {
        boardDetailsCache.delete(fqbn);
    }
};

const readBoardDetails = async (fqbn) => {
    const detailsArgs = [
        'board',
        'details',
        '-b',
        fqbn,
    ];

    return cli.runJson(detailsArgs);
};

const loadBoardOptions = async (project) => {
    const details = await loadBoardDetails(project);

    return details.config_options ?? [];
};

const loadProgrammers = async (project) => {
    const details = await loadBoardDetails(project);

    return details.programmers ?? [];
};

const getCurrentOptionValue = (project, boardOption) => {
    const savedValue = project.boardOptions[boardOption.option];
    const { values: optionValues } = boardOption;
    const [firstValue] = optionValues;

    return optionValues.find((optionValue) => optionValue.value === savedValue)
        ?? optionValues.find((optionValue) => optionValue.selected)
        ?? firstValue;
};

module.exports = {
    initBoardData,
    reloadBoardData,
    loadBoardNames,
    onDidChangeBoardNames: boardNamesChanged.event,
    getBoardName,
    getSavedNeedsProgrammer,
    rememberNeedsProgrammer,
    getCachedBoards,
    loadAllBoards,
    getLastDetectedPorts,
    detectPorts,
    loadBoardDetails,
    loadBoardOptions,
    loadProgrammers,
    getCurrentOptionValue,
};
