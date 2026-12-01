'use strict';

const childProcess = require('child_process');
const { state, stub, check, src, createContext, restartExtension } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir, runAsCommand } = require('../support/helpers');

// Real output of "reg query HKLM\HARDWARE\DEVICEMAP\SERIALCOMM" on Windows 11 with a CH340 adapter
const REGISTRY_OUTPUT = [
    '',
    'HKEY_LOCAL_MACHINE\\HARDWARE\\DEVICEMAP\\SERIALCOMM',
    '    \\Device\\Serial2    REG_SZ    COM14',
    '',
].join('\r\n');


// The test runner switches the check off, a fresh module has the real one
const loadRealPortPresence = (answerRegistryQuery) => {
    restartExtension();
    stub(childProcess, 'execFile', (command, args, options, callback) => {
        answerRegistryQuery(callback);
    });

    return src('board/portPresence.js');
};

const connectedPortsAreKnown = async () => {
    const portPresence = loadRealPortPresence((callback) => callback(null, { stdout: REGISTRY_OUTPUT }));

    check('before the first check: nothing reported missing', !portPresence.isPortMissing('COM7'));

    await portPresence.updatePresentPorts();

    check('connected port: not missing', !portPresence.isPortMissing('COM14'));
    check('unplugged port: missing', portPresence.isPortMissing('COM7'));
    check('network port: never missing', !portPresence.isPortMissing('192.168.1.42'));
    check('no port selected: nothing missing', !portPresence.isPortMissing(''));
};

const unreadableRegistryReportsNothing = async () => {
    const portPresence = loadRealPortPresence((callback) => callback(new Error('key not found')));

    await portPresence.updatePresentPorts();

    check('unreadable registry: no port reported missing', !portPresence.isPortMissing('COM7'));
};

const statusBarMarksMissingPort = () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM3',
    });

    stub(src('board/portPresence.js'), 'isPortMissing', (port) => port === 'COM3');
    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('views/statusBar.js').createStatusBar(createContext());

    const portItem = state.statusItems.find((item) => item.command === 'arduinoSot.selectPort');

    check('missing port: disconnected icon', portItem?.text === '$(debug-disconnect) COM3', portItem?.text);
    check('missing port: warning color of the theme', portItem?.color?.id === 'arduinoSot.statusBarWarningForeground');
    check('missing port: no background color', !portItem?.backgroundColor);
    check('missing port: tooltip says so', portItem?.tooltip === 'COM3 is not connected', portItem?.tooltip);

    removeDir(dir);
};

const uploadAsksForMissingPort = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM3',
    });
    const uploadCalls = [];

    stub(src('board/portPresence.js'), 'isPortMissing', (port) => port === 'COM3');
    stub(src('board/portSelection.js'), 'selectPort', async () => 'COM14');
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        uploadCalls.push(args.join(' '));
        return true;
    });

    await runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));

    const [uploadCall] = uploadCalls;

    check(
        'missing port before the upload: port selection, then upload there',
        uploadCall?.includes('-p COM14'),
        uploadCall,
    );

    removeDir(dir);
};

const portSelectionChecksAgain = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM14',
    });
    const portList = {
        detected_ports: [
            { port: { address: 'COM14' } },
        ],
    };
    const presenceChecks = [];

    stub(src('board/portPresence.js'), 'updatePresentPorts', async () => {
        presenceChecks.push(Date.now());
    });
    stub(src('cli/cli.js'), 'runJson', async () => portList);
    state.answers.push('COM14');

    await runAsCommand(() => src('board/portSelection.js').selectPort(openProject(dir)));

    const { length: checkCount } = presenceChecks;

    check('port selection: ports checked again, the mark goes away', checkCount === 1, checkCount);

    removeDir(dir);
};

module.exports = [
    ['connected ports are known', connectedPortsAreKnown],
    ['port selection checks the ports again', portSelectionChecksAgain],
    ['unreadable registry reports nothing', unreadableRegistryReportsNothing],
    ['status bar marks a missing port', statusBarMarksMissingPort],
    ['upload asks for a missing port', uploadAsksForMissingPort],
];
