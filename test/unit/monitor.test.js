'use strict';

const { EventEmitter } = require('events');
const { state, check } = require('../support/toolkit');
const { createProjectDir, openProject } = require('../support/helpers');
const { createMonitorTest } = require('../support/monitorFakes');


const startFailure = async () => {
    const failingProcess = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        stdin: new EventEmitter(),
        kill: () => { },
    });
    const { monitor, project } = createMonitorTest(() => failingProcess);

    await monitor.toggleMonitor(project);
    failingProcess.emit('error', new Error('spawn arduino-cli ENOENT'));
    failingProcess.stdin.emit('error', new Error('write EPIPE'));

    const { shownText } = state.terminals[0];

    check('failed start: shown in the terminal, no crash', shownText.includes('spawn arduino-cli ENOENT'));
    check('write to an ended process: shown in the terminal, no crash', shownText.includes('write EPIPE'));
    monitor.closeMonitor();
};

const switchOffAndOn = async () => {
    const { monitor, project, spawnedProcesses } = createMonitorTest();

    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);

    const [firstTerminal] = state.terminals;

    check('off: process ends, port is free', spawnedProcesses[0].isKilled && !monitor.isRunning());
    check('off: terminal stays open, so the panel stays', !firstTerminal.isDisposed);

    const projectAfterUpload = await monitor.suspendMonitor();
    const startDuringUpload = await monitor.toggleMonitor(project).catch((error) => error);

    check('upload while off: monitor is not reopened afterwards', projectAfterUpload === null);
    check(
        'during the upload: monitor does not start, the port stays free',
        startDuringUpload instanceof Error && spawnedProcesses.length === 1,
        startDuringUpload?.message,
    );

    monitor.resumeMonitor(projectAfterUpload);
    await monitor.toggleMonitor(project);

    const [, secondTerminal] = state.terminals;

    check(
        'on again: new terminal, the old one closes afterwards',
        monitor.isRunning() && firstTerminal.isDisposed && !secondTerminal?.isDisposed,
    );
    monitor.closeMonitor();
};

const timestamp = async () => {
    const { monitor, project, spawnedArgs } = createMonitorTest();

    await monitor.toggleMonitor(project);
    state.monitorTimestamp = true;
    await monitor.restartMonitor();
    monitor.closeMonitor();
    state.monitorTimestamp = false;
    await monitor.restartMonitor();

    const [withoutTimestamp, withTimestamp] = spawnedArgs;
    const expectedArgs = 'monitor -p COM7 -c baudrate=115200 --quiet -b arduino:avr:uno';

    check('off: port, baud rate, board, no timestamp', withoutTimestamp === expectedArgs, withoutTimestamp);
    check('on: restart of the monitor adds --timestamp', withTimestamp?.endsWith(' --timestamp'), withTimestamp);
    check('closed monitor is not reopened by a restart', spawnedArgs.length === 2, spawnedArgs);
};

const baudrateOfAnotherProject = async () => {
    const { monitor, project, spawnedProcesses } = createMonitorTest();

    await monitor.toggleMonitor(project);
    state.answers.push('9600');
    await monitor.selectBaudrate(openProject(createProjectDir({ port: 'COM8' })));

    check('baud rate of another project: monitor keeps going', spawnedProcesses.length === 1, spawnedProcesses.length);

    state.answers.push('9600');
    await monitor.selectBaudrate(project);

    check('baud rate of its own project: monitor restarts', spawnedProcesses.length === 2, spawnedProcesses.length);
    monitor.closeMonitor();
};

module.exports = [
    ['monitor start failure', startFailure],
    ['monitor off and on', switchOffAndOn],
    ['monitor timestamp', timestamp],
    ['baud rate of another project', baudrateOfAnotherProject],
];
