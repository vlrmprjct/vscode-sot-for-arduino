'use strict';

const { EventEmitter } = require('events');
const { stub, src, createContext } = require('./toolkit');
const { createProjectDir, openProject } = require('./helpers');


const createFakeProcess = () => {
    const ignoreEvent = () => { };

    const processEvents = new EventEmitter();

    const fakeProcess = {
        isKilled: false,
        stdout: { on: ignoreEvent },
        stderr: { on: ignoreEvent },
        stdin: {
            write: ignoreEvent,
            on: ignoreEvent,
        },
        on: (event, listener) => processEvents.on(event, listener),
        kill: () => {
            fakeProcess.isKilled = true;
            processEvents.emit('close', null);
        },
    };

    return fakeProcess;
};

const createMonitorTest = () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const spawnedProcesses = [];
    const monitor = src('monitor/monitor.js');

    stub(src('cli/cli.js'), 'spawnCli', () => {
        const fakeProcess = createFakeProcess();

        spawnedProcesses.push(fakeProcess);
        return fakeProcess;
    });
    monitor.initMonitor(createContext().workspaceState);

    return {
        dir,
        monitor,
        project: openProject(dir),
        spawnedProcesses,
    };
};

module.exports = {
    createFakeProcess,
    createMonitorTest,
};
