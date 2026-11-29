'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, createProjectDir, openProject, runAsCommand, removeDir } = require('../support/helpers');

const TOOL_NAME = process.platform === 'win32' ? 'serial-discovery.exe' : 'serial-discovery';

// Real output of serial-discovery 1.5.2 on Windows (two CH340 adapters), split at the QUIT command
const START_OUTPUT = `{
  "eventType": "hello",
  "message": "OK",
  "protocolVersion": 1
}
{
  "eventType": "start_sync",
  "message": "OK"
}
{
  "eventType": "add",
  "port": {
    "address": "COM14",
    "label": "COM14",
    "protocol": "serial",
    "protocolLabel": "Serial Port (USB)",
    "properties": {
      "pid": "0x7523",
      "serialNumber": "",
      "vid": "0x1A86"
    }
  }
}
{
  "eventType": "add",
  "port": {
    "address": "COM22",
    "label": "COM22",
    "protocol": "serial",
    "protocolLabel": "Serial Port (USB)",
    "properties": {
      "pid": "0x7523",
      "serialNumber": "",
      "vid": "0x1A86"
    }
  }
}
`;
const QUIT_OUTPUT = `{
  "eventType": "quit",
  "message": "OK"
}
`;
const START_ERROR_OUTPUT = `{
  "eventType": "start_sync",
  "error": true,
  "message": "Error starting discovery"
}
`;


// A new .exe stays locked by the virus scan of the GitHub runner, its temp folder could not be removed.
// So only the version folders are real, the tool file is reported as present.
const createSotWithTools = (versions) => {
    const root = createTempDir('sot-root-');
    const { existsSync } = fs;

    for (const version of versions) {
        const versionDir = path.join(root, 'boards', 'packages', 'builtin', 'tools', 'serial-discovery', version);

        fs.mkdirSync(versionDir, { recursive: true });
    }

    stub(fs, 'existsSync', (file) => {
        return String(file).endsWith(TOOL_NAME) || existsSync(file);
    });

    return root;
};

const createFakeDiscovery = (startOutput) => {
    const processEvents = new EventEmitter();
    const stdout = new EventEmitter();
    const ignoreEvent = () => { };

    const answerCommand = (command) => {
        const isQuit = command.startsWith('QUIT');

        setImmediate(() => {
            stdout.emit('data', isQuit ? QUIT_OUTPUT : startOutput);

            if (isQuit) {
                processEvents.emit('close', 0);
            }
        });
    };

    return {
        stdout,
        stdin: {
            write: answerCommand,
            on: ignoreEvent,
        },
        on: (event, listener) => processEvents.on(event, listener),
    };
};

const stubDiscovery = (startOutput) => {
    const startedTools = [];

    stub(src('cli/cliProcess.js'), 'spawnTextProcess', (command) => {
        startedTools.push(command);
        return createFakeDiscovery(startOutput);
    });

    return startedTools;
};


const portsFromNewestTool = async () => {
    state.root = createSotWithTools([
        '1.4.0',
        '1.5.2',
    ]);
    const startedTools = stubDiscovery(START_OUTPUT);

    const ports = await src('board/serialPorts.js').loadSerialPorts();
    const addresses = ports.map((detectedPort) => detectedPort.port.address).join();
    const [firstPort] = ports;

    check('serial ports: newest tool version started', startedTools[0]?.includes('1.5.2'), startedTools[0]);
    check('serial ports: both ports found', addresses === 'COM14,COM22', addresses);
    check(
        'serial ports: same fields as "arduino-cli board list"',
        firstPort.port.protocol_label === 'Serial Port (USB)' && firstPort.port.properties.vid === '0x1A86',
        JSON.stringify(firstPort),
    );
};

const noToolInstalled = async () => {
    state.root = createTempDir('sot-root-');

    const ports = await src('board/serialPorts.js').loadSerialPorts();

    check('serial ports: without the tool the caller asks arduino-cli', ports === null);
};

const startError = async () => {
    state.root = createSotWithTools(['1.5.2']);
    stubDiscovery(START_ERROR_OUTPUT);

    const message = await src('board/serialPorts.js').loadSerialPorts().catch((error) => error.message);

    check('serial ports: an error of the tool is shown', message === 'Error starting discovery', message);
};

const portSelectionWithoutCli = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano' });
    const cliCalls = [];

    state.root = createSotWithTools(['1.5.2']);
    stubDiscovery(START_OUTPUT);
    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return {};
    });

    await runAsCommand(() => src('board/boardSelection.js').selectPort(openProject(dir)));

    const [portPick] = state.quickPicks;

    await waitUntilLoaded(portPick);

    const [firstItem] = portPick.items;

    check('port selection: no arduino-cli call', cliCalls.length === 0, cliCalls.join());
    check(
        'port selection: port type and USB id shown',
        firstItem?.description === 'Serial Port (USB) · 1A86:7523',
        firstItem?.description,
    );

    removeDir(dir);
};

const waitUntilLoaded = async (quickPick) => {
    const giveUpTime = Date.now() + 2000;

    while (quickPick.busy && Date.now() < giveUpTime) {
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
};

module.exports = [
    ['serial ports from the newest serial-discovery', portsFromNewestTool],
    ['serial ports without serial-discovery', noToolInstalled],
    ['serial-discovery reports an error', startError],
    ['port selection without arduino-cli', portSelectionWithoutCli],
];
