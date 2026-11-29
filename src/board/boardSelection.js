'use strict';

const vscode = require('vscode');
const projects = require('../project/projects');
const boardData = require('./boardData');
const serialPorts = require('./serialPorts');
const { createSeparator, showQuickPickOrCancel, showLiveQuickPick } = require('../common/quickPick');

const { l10n } = vscode;

const UNTIL_CANCELLED = true;


const setUpProject = async () => {
    const project = projects.loadEditorProject() ?? projects.createProjectForActiveSketch();

    await selectBoard(project);

    return projects.loadActiveProject();
};

const selectBoard = async (project) => {
    const choice = await showLiveQuickPick({
        title: l10n.t('{0}: Board', project.name),
        matchOnDescription: true,
        items: createBoardItems(boardData.getCachedBoards(), boardData.getLastDetectedPorts()),
        loadItems: loadBoardItems,
        loadingText: l10n.t('Searching for connected boards…'),
        isCurrent: (item) => isCurrentBoard(item, project.config),
    });

    project.setBoard(choice.fqbn, choice.port);
};

const isCurrentBoard = (item, { board, port }) => {
    return Boolean(board) && item.fqbn === board && (item.port ?? port) === port;
};

const loadBoardItems = async () => {
    const boards = await boardData.loadAllBoards();
    const ports = await detectPortsOrNone();

    return createBoardItems(boards, ports);
};

const detectPortsOrNone = async () => {
    try {
        return await boardData.detectPorts();
    } catch {
        return [];
    }
};

const createBoardItems = (boards, ports) => {
    const items = getDetectedBoards(ports).map(createDetectedBoardItem);

    if (items.length > 0) {
        items.push(createSeparator());
    }

    for (const board of boards) {
        items.push({
            label: board.name,
            description: board.fqbn,
            fqbn: board.fqbn,
        });
    }

    return items;
};

const getDetectedBoards = (ports) => {
    const detectedBoards = [];

    for (const detectedPort of ports) {
        const matchingBoards = detectedPort.matching_boards ?? [];

        for (const board of matchingBoards) {
            detectedBoards.push({
                ...board,
                port: detectedPort.port.address,
            });
        }
    }

    return detectedBoards;
};

const createDetectedBoardItem = (board) => {
    return {
        label: `$(plug) ${board.name}`,
        description: l10n.t('{0} · detected on {1}', board.fqbn, board.port),
        fqbn: board.fqbn,
        port: board.port,
    };
};


const selectPort = async (project) => {
    const choice = await showLiveQuickPick({
        title: l10n.t('{0}: Port', project.name),
        items: createPortItems(boardData.getLastDetectedPorts(), project),
        loadItems: async () => {
            const ports = await loadPorts();

            return createPortItems(ports, project);
        },
        loadingText: l10n.t('Searching for ports…'),
        emptyText: l10n.t('No port found. Is the board connected?'),
        isCurrent: (item) => item.label === project.config.port,
    });

    const { label: port } = choice;

    project.update({ port });

    return port;
};

const loadPorts = async () => {
    const foundPorts = await serialPorts.loadSerialPorts();

    return foundPorts ?? boardData.detectPorts();
};

const createPortItems = (ports, project) => {
    return ports.map((detectedPort) => createPortItem(detectedPort, project));
};

const createPortItem = (detectedPort, project) => {
    const { address } = detectedPort.port;
    const isSelected = address === project.config.port;

    return {
        label: address,
        description: formatBoardNames(detectedPort) || formatPortType(detectedPort.port),
        detail: isSelected ? l10n.t('currently selected') : '',
    };
};

// Only arduino-cli knows which board belongs to a port, the names of its last search are kept
const formatBoardNames = (detectedPort) => {
    const { address } = detectedPort.port;
    const lastSearchResult = boardData.getLastDetectedPorts().find((lastPort) => lastPort.port.address === address);
    const matchingBoards = detectedPort.matching_boards ?? lastSearchResult?.matching_boards ?? [];

    return matchingBoards.map((board) => board.name).join(', ');
};

const formatPortType = (port) => {
    const { protocol_label: protocolLabel, properties } = port;
    const hasUsbId = Boolean(properties?.vid) && Boolean(properties?.pid);

    if (!hasUsbId) {
        return protocolLabel;
    }

    const usbId = `${properties.vid}:${properties.pid}`.replace(/0x/g, '').toUpperCase();

    return `${protocolLabel} · ${usbId}`;
};


const selectBoardOptions = async (project) => {
    const boardOptions = await boardData.loadBoardOptions(project);

    if (boardOptions.length === 0) {
        vscode.window.showInformationMessage(l10n.t('This board has no options.'));
        return;
    }

    while (UNTIL_CANCELLED) {
        const items = boardOptions.map((boardOption) => createBoardOptionItem(project, boardOption));
        const choice = await showQuickPickOrCancel(items, l10n.t('{0}: Board options', project.name));

        await selectOptionValue(project, choice.boardOption);
    }
};

const createBoardOptionItem = (project, boardOption) => {
    const currentValue = boardData.getCurrentOptionValue(project, boardOption);

    return {
        label: boardOption.option_label,
        description: currentValue.value_label,
        boardOption,
    };
};

const selectBoardOption = async (project, optionKey) => {
    const boardOptions = await boardData.loadBoardOptions(project);
    const boardOption = boardOptions.find((candidate) => candidate.option === optionKey);

    if (!boardOption) {
        return;
    }

    await selectOptionValue(project, boardOption);
};

const selectOptionValue = async (project, boardOption) => {
    const currentValue = boardData.getCurrentOptionValue(project, boardOption);

    const items = boardOption.values.map((optionValue) => {
        return {
            label: optionValue.value_label,
            description: optionValue === currentValue ? l10n.t('current') : '',
            value: optionValue.value,
        };
    });

    const choice = await showQuickPickOrCancel(items, boardOption.option_label);

    project.saveBoardOptions({
        ...project.boardOptions,
        [boardOption.option]: choice.value,
    });
};


const selectProgrammer = async (project) => {
    const programmers = await boardData.loadProgrammers(project);

    const items = programmers.map((programmer) => {
        return {
            label: programmer.name,
            description: programmer.id,
            id: programmer.id,
        };
    });

    const choice = await showQuickPickOrCancel(items, l10n.t('{0}: Programmer', project.name));

    project.update({ programmer: choice.id });

    return choice.id;
};

const selectProgrammerIdIfMissing = async (project) => {
    const { programmer: savedProgrammer } = project.config;

    if (!savedProgrammer) {
        return selectProgrammer(project);
    }

    const programmers = await boardData.loadProgrammers(project);
    const programmer = findProgrammer(programmers, savedProgrammer);

    if (programmer) {
        return programmer.id;
    }

    vscode.window.showWarningMessage(l10n.t('Programmer "{0}" does not exist for this board.', savedProgrammer));

    return selectProgrammer(project);
};

// Older projects save "ATTinyCore:arduinoasisp", "arduinoasisp" or the name "Arduino as ISP"
const findProgrammer = (programmers, savedProgrammer) => {
    const idWithoutVendor = savedProgrammer.replace(/^.*:/, '');

    return programmers.find((programmer) => programmer.id === savedProgrammer)
        ?? programmers.find((programmer) => programmer.id === idWithoutVendor)
        ?? programmers.find((programmer) => programmer.name === savedProgrammer);
};

module.exports = {
    setUpProject,
    selectBoard,
    selectPort,
    selectBoardOptions,
    selectBoardOption,
    selectProgrammer,
    selectProgrammerIdIfMissing,
};
