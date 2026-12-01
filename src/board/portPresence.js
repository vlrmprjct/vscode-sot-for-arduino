'use strict';

const vscode = require('vscode');
const childProcess = require('child_process');
const fs = require('fs');
const util = require('util');

const execFile = util.promisify(childProcess.execFile);

// Windows lists the connected serial ports here, much faster than the board discoveries of arduino-cli
const SERIAL_PORTS_KEY = 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM';
const UNIX_PORT_NAME = /^(?:ttyUSB|ttyACM|cu\.)/;
const LOCAL_PORT = /^(?:COM\d+|\/dev\/.+)$/i;

const presenceChanged = new vscode.EventEmitter();

let presentPorts = null;


// Without an answer the ports are unknown, a missing port is then not reported
const updatePresentPorts = async () => {
    const ports = await loadPresentPorts().catch(() => null);
    const isChanged = ports?.join() !== presentPorts?.join();

    presentPorts = ports;

    if (isChanged) {
        presenceChanged.fire();
    }
};

// Network ports can't be checked this way
const isPortMissing = (port) => {
    const isCheckable = Boolean(presentPorts) && LOCAL_PORT.test(port ?? '');

    return isCheckable && !presentPorts.includes(port);
};

const loadPresentPorts = () => {
    return process.platform === 'win32' ? loadWindowsPorts() : loadUnixPorts();
};

const loadWindowsPorts = async () => {
    const args = [
        'query',
        SERIAL_PORTS_KEY,
    ];
    const { stdout } = await execFile('reg', args, { windowsHide: true });

    return parseRegistryPorts(stdout);
};

const parseRegistryPorts = (registryText) => {
    const matches = registryText.matchAll(/REG_SZ\s+(?<port>\S+)/g);
    const ports = [...matches].map((match) => match.groups.port);

    return ports.sort();
};

const loadUnixPorts = async () => {
    const deviceNames = await fs.promises.readdir('/dev');
    const portNames = deviceNames.filter((name) => UNIX_PORT_NAME.test(name));

    return portNames.map((name) => `/dev/${name}`).sort();
};

module.exports = {
    onDidChange: presenceChanged.event,
    updatePresentPorts,
    isPortMissing,
    parseRegistryPorts,
};
