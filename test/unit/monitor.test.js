'use strict';

const { EventEmitter } = require('events');
const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir } = require('../support/helpers');
const { createFakeProcess, createMonitorTest } = require('../support/monitorFakes');


const startFailure = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const monitor = src('monitor/monitor.js');
    const failingProcess = new EventEmitter();

    failingProcess.stdout = new EventEmitter();
    failingProcess.stderr = new EventEmitter();
    failingProcess.stdin = new EventEmitter();
    failingProcess.kill = () => { };

    stub(src('cli/cli.js'), 'spawnCli', () => failingProcess);

    monitor.initMonitor(createContext().workspaceState);
    await monitor.toggleMonitor(openProject(dir));

    failingProcess.emit('error', new Error('spawn arduino-cli ENOENT'));
    failingProcess.stdin.emit('error', new Error('write EPIPE'));

    const [terminal] = state.terminals;

    check('failed start: shown in the terminal, no crash', terminal.shownText.includes('spawn arduino-cli ENOENT'));
    check('write to an ended process: shown in the terminal, no crash', terminal.shownText.includes('write EPIPE'));

    monitor.closeMonitor();
    removeDir(dir);
};

const switchOffAndOn = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const processes = [];
    const monitor = src('monitor/monitor.js');
    const project = openProject(dir);

    stub(src('cli/cli.js'), 'spawnCli', () => {
        const fakeProcess = createFakeProcess();

        processes.push(fakeProcess);
        return fakeProcess;
    });

    monitor.initMonitor(createContext().workspaceState);
    await monitor.toggleMonitor(project);
    await monitor.toggleMonitor(project);

    const [firstTerminal] = state.terminals;

    check('off: process ends, port is free', processes[0].isKilled && !monitor.isRunning());
    check('off: terminal stays open, so the panel stays', !firstTerminal.isDisposed);
    const projectAfterUpload = await monitor.suspendMonitor();
    const startDuringUpload = await monitor.toggleMonitor(project).catch((error) => error);

    check('upload while off: monitor is not reopened afterwards', projectAfterUpload === null);
    check(
        'during the upload: monitor does not start, the port stays free',
        startDuringUpload instanceof Error && processes.length === 1,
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
    removeDir(dir);
};

const timestamp = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const monitorCalls = [];
    const monitor = src('monitor/monitor.js');

    stub(src('cli/cli.js'), 'spawnCli', (args) => {
        monitorCalls.push(args.join(' '));
        return createFakeProcess();
    });

    monitor.initMonitor(createContext().workspaceState);
    await monitor.toggleMonitor(openProject(dir));

    state.monitorTimestamp = true;
    await monitor.restartMonitor();
    monitor.closeMonitor();

    state.monitorTimestamp = false;
    await monitor.restartMonitor();

    const [withoutTimestamp, withTimestamp] = monitorCalls;

    check(
        'off: port, baud rate, board, no timestamp',
        withoutTimestamp === 'monitor -p COM7 -c baudrate=115200 --quiet -b arduino:avr:uno',
        withoutTimestamp,
    );
    check(
        'on: restart of the running monitor adds --timestamp',
        withTimestamp?.endsWith(' --timestamp'),
        withTimestamp,
    );
    check('closed monitor is not reopened by a restart', monitorCalls.length === 2, monitorCalls.join(' | '));

    removeDir(dir);
};

const baudrateOfAnotherProject = async () => {
    const { dir, monitor, project, spawnedProcesses } = createMonitorTest();
    const otherDir = createProjectDir({ port: 'COM8' });

    await monitor.toggleMonitor(project);
    state.answers.push('9600');
    await monitor.selectBaudrate(openProject(otherDir));

    check('baud rate of another project: the running monitor keeps going', spawnedProcesses.length === 1, spawnedProcesses.length);

    state.answers.push('9600');
    await monitor.selectBaudrate(project);

    check('baud rate of its own project: the monitor restarts with it', spawnedProcesses.length === 2, spawnedProcesses.length);

    monitor.closeMonitor();
    removeDir(dir);
    removeDir(otherDir);
};

module.exports = [
    ['monitor start failure', startFailure],
    ['monitor off and on', switchOffAndOn],
    ['monitor timestamp', timestamp],
    ['baud rate of another project', baudrateOfAnotherProject],
];
