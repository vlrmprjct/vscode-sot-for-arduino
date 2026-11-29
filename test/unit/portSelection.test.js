'use strict';

const { state, stub, check, src } = require('../support/toolkit');
const { createProjectDir, openProject, runAsCommand, removeDir } = require('../support/helpers');

// Real output of "arduino-cli board list --format json" 1.6.0 on Windows (two CH340 adapters, unknown boards)
const CH340_BOARD_LIST = {
    detected_ports: [
        {
            port: {
                address: 'COM14',
                label: 'COM14',
                protocol: 'serial',
                protocol_label: 'Serial Port (USB)',
                properties: {
                    pid: '0x7523',
                    serialNumber: '',
                    vid: '0x1A86',
                },
            },
        },
        {
            port: {
                address: 'COM23',
                label: 'COM23',
                protocol: 'serial',
                protocol_label: 'Serial Port (USB)',
                properties: {
                    pid: '0x7523',
                    serialNumber: '',
                    vid: '0x1A86',
                },
            },
        },
    ],
};


const unknownBoardShowsUsbId = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano' });
    const cliCalls = [];

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return CH340_BOARD_LIST;
    });

    state.answers.push('COM23');
    await runAsCommand(() => src('board/portSelection.js').selectPort(openProject(dir)));

    const [portPick] = state.quickPicks;
    const [firstItem] = portPick.items;

    check('port selection: asks arduino-cli', cliCalls.join() === 'board list', cliCalls.join());
    check(
        'port selection: unknown board shows port type and USB id',
        firstItem?.description === 'Serial Port (USB) · 1A86:7523',
        firstItem?.description,
    );
    check('port selection: port saved', openProject(dir).config.port === 'COM23');

    removeDir(dir);
};

module.exports = [
    ['port of an unknown board shows its USB id', unknownBoardShowsUsbId],
];
