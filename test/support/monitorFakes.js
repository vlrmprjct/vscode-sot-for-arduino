'use strict';

const { EventEmitter } = require('events');
const { stub, src, createContext } = require('./toolkit');
const { createProjectDir, openProject } = require('./helpers');


// endDelay: milliseconds between kill() and the end of the process, like a port that is released late
const createFakeProcess = ({ endDelay = 0, events = [] } = {}) => {
    const ignoreEvent = () => { };
    const processEvents = new EventEmitter();
    const end = () => {
        events.push('end');
        processEvents.emit('close', null);
    };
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
            return endDelay === 0 ? end() : setTimeout(end, endDelay);
        },
    };

    events.push('start');
    return fakeProcess;
};

const createMonitorTest = (createProcess = createFakeProcess) => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM7',
    });
    const spawnedProcesses = [];
    const spawnedArgs = [];
    const monitor = src('monitor/monitor.js');

    stub(src('cli/cli.js'), 'spawnCli', (args) => {
        const fakeProcess = createProcess();

        spawnedArgs.push(args.join(' '));
        spawnedProcesses.push(fakeProcess);
        return fakeProcess;
    });
    monitor.initMonitor(createContext().workspaceState);

    return {
        dir,
        monitor,
        project: openProject(dir),
        spawnedProcesses,
        spawnedArgs,
    };
};

// Timers wait until the test runs them
const holdTimers = () => {
    const timers = [];

    stub(global, 'setTimeout', (callback) => {
        timers.push(callback);
        return { unref: () => { } };
    });

    return () => timers.forEach((callback) => callback());
};

module.exports = {
    createFakeProcess,
    createMonitorTest,
    holdTimers,
};
