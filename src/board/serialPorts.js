'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const cliProcess = require('../cli/cliProcess');
const { isNewer } = require('../common/versions');

const { l10n } = vscode;

const TOOL_NAME = process.platform === 'win32' ? 'serial-discovery.exe' : 'serial-discovery';
const START_COMMANDS = 'HELLO 1 "SoT for Arduino"\nSTART_SYNC\n';
const QUIT_COMMAND = 'QUIT\n';
const SETTLE_MILLISECONDS = 300;
const TIME_LIMIT_SECONDS = 5;


// "arduino-cli board list" starts the same tool, but first reads all catalogs and platforms (seconds).
// arduino-cli installs the tool on its first start. Should it be missing (interrupted download, deleted),
// the caller asks arduino-cli, which downloads it again.
const loadSerialPorts = async () => {
    const toolFile = findNewestTool();

    if (!toolFile) {
        return null;
    }

    const discoveryOutput = await runDiscovery(toolFile);

    return parseSerialPorts(discoveryOutput);
};

const findNewestTool = () => {
    const toolDir = path.join(cli.getDirs().data, 'packages', 'builtin', 'tools', 'serial-discovery');

    if (!fs.existsSync(toolDir)) {
        return '';
    }

    const versions = fs.readdirSync(toolDir);
    const newestVersion = versions.reduce((newest, version) => {
        return isNewer(version, newest) ? version : newest;
    }, versions[0]);
    const toolFile = path.join(toolDir, newestVersion ?? '', TOOL_NAME);

    return fs.existsSync(toolFile) ? toolFile : '';
};

// START_SYNC reports the connected ports a few milliseconds after its answer, it has no end marker.
// arduino-cli waits a fixed time as well (--discovery-timeout, 1 s).
const runDiscovery = (toolFile) => {
    return new Promise((resolve, reject) => {
        const discovery = cliProcess.spawnTextProcess(toolFile, [], { windowsHide: true });
        const outputParts = [];
        const timeLimit = setTimeout(() => {
            cliProcess.stopProcess(discovery);
            reject(new Error(l10n.t('The port search did not answer within {0} seconds.', TIME_LIMIT_SECONDS)));
        }, TIME_LIMIT_SECONDS * 1000);

        discovery.stdout.once('data', () => {
            setTimeout(() => discovery.stdin.write(QUIT_COMMAND), SETTLE_MILLISECONDS);
        });
        discovery.stdout.on('data', (text) => outputParts.push(text));
        discovery.stdin.on('error', ignoreError);

        discovery.on('error', (error) => {
            clearTimeout(timeLimit);
            reject(error);
        });

        discovery.on('close', () => {
            clearTimeout(timeLimit);
            resolve(outputParts.join(''));
        });

        discovery.stdin.write(START_COMMANDS);
    });
};

const ignoreError = () => { };

// The tool writes one JSON object after the other without a separator
const parseSerialPorts = (discoveryOutput) => {
    const eventList = `[${discoveryOutput.replace(/}\s*{/g, '},{')}]`;
    const portsByAddress = new Map();

    for (const discoveryEvent of JSON.parse(eventList)) {
        applyEvent(portsByAddress, discoveryEvent);
    }

    return [...portsByAddress.values()];
};

const applyEvent = (portsByAddress, discoveryEvent) => {
    const { eventType, port, error, message } = discoveryEvent;

    if (error) {
        throw new Error(message);
    }

    if (eventType === 'add') {
        portsByAddress.set(port.address, createDetectedPort(port));
    }

    if (eventType === 'remove') {
        portsByAddress.delete(port.address);
    }
};

const createDetectedPort = (port) => {
    const { protocolLabel, ...portFields } = port;

    return {
        port: {
            ...portFields,
            protocol_label: protocolLabel,
        },
    };
};

module.exports = {
    loadSerialPorts,
};
