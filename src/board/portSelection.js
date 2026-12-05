'use strict';

const vscode = require('vscode');
const portWatcher = require('./portWatcher');
const { showLiveQuickPick } = require('../common/quickPick');

const { l10n } = vscode;


// After a crash the watcher starts again here, not in a loop.
// A USB programmer (USBasp) needs no serial port, "Without port" is offered for it and not saved.
const selectPort = async (project, { allowNoPort = false } = {}) => {
    portWatcher.setProjectActive(true);

    const choice = await showLiveQuickPick({
        title: l10n.t('{0}: Port', project.name),
        items: createPortItems(portWatcher.getLastDetectedPorts(), project, allowNoPort),
        loadItems: async () => {
            const ports = await portWatcher.detectPorts();

            return createPortItems(ports, project, allowNoPort);
        },
        loadingText: l10n.t('Searching for ports…'),
        emptyText: l10n.t('No port found. Is the board connected?'),
        isCurrent: (item) => item.label === project.config.port,
    });

    if (choice.isWithoutPort) {
        return '';
    }

    const { label: port } = choice;

    project.update({ port });

    return port;
};

const createPortItems = (ports, project, allowNoPort) => {
    const portItems = ports.map((detectedPort) => createPortItem(detectedPort, project));

    if (allowNoPort) {
        portItems.push(createWithoutPortItem());
    }

    return portItems;
};

const createWithoutPortItem = () => {
    return {
        label: l10n.t('Without port'),
        description: l10n.t('USB programmer, e.g. USBasp'),
        isWithoutPort: true,
    };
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

const formatBoardNames = (detectedPort) => {
    const matchingBoards = detectedPort.matching_boards ?? [];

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
