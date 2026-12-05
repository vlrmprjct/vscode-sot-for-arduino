'use strict';

const { state, stub, check, src } = require('../support/toolkit');
const { createProjectDir, openProject, runAsCommand } = require('../support/helpers');

// Real output of "arduino-cli board list --format json" 1.6.0 on Windows (CH340 adapter, unknown board)
const CH340_BOARD_LIST = {
    detected_ports: [
        {
            port: {
                address: 'COM23',
                label: 'COM23',
                protocol: 'serial',
                protocol_label: 'Serial Port (USB)',
                properties: { pid: '0x7523', serialNumber: '', vid: '0x1A86' },
            },
        },
    ],
};


const portWithoutWatcher = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano' });
    const cliCalls = [];

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return CH340_BOARD_LIST;
    });
    state.answers.push('COM23');
    await runAsCommand(() => src('board/portSelection.js').selectPort(openProject(dir)));

    check('port selection: asks arduino-cli', cliCalls.join() === 'board list', cliCalls);
    check('port selection: port saved', openProject(dir).config.port === 'COM23');
};

const withoutPortForProgrammer = async () => {
    const dir = createProjectDir({ board: 'ATTinyCore:avr:attinyx5', port: 'COM8' });
    const { selectPort } = src('board/portSelection.js');

    stub(src('cli/cli.js'), 'runJson', async () => ({ detected_ports: [] }));

    state.answers.push('Without port');
    await runAsCommand(() => selectPort(openProject(dir)));

    const hasNoPortItem = state.quickPicks.at(-1).items.some((item) => item.label === 'Without port');

    check('normal port selection: no "Without port"', !hasNoPortItem);

    state.answers.push('Without port');

    const port = await runAsCommand(() => selectPort(openProject(dir), { allowNoPort: true }));

    check('for a programmer: "Without port" gives no port', port === '', port);
    check('"Without port" is not saved', openProject(dir).config.port === 'COM8', openProject(dir).config.port);
};

module.exports = [
    ['port selection without the watcher', portWithoutWatcher],
    ['"Without port" for a USB programmer', withoutPortForProgrammer],
];
