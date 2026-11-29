'use strict';

const vscode = require('vscode');
const boardData = require('./boardData');
const serialPorts = require('./serialPorts');
const { showLiveQuickPick } = require('../common/quickPick');

const { l10n } = vscode;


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

module.exports = {
    selectPort,
};
