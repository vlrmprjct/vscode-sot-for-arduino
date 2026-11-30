'use strict';

const vscode = require('vscode');

// A log channel of VS Code: its gear in the output panel sets the level, written only with "Debug" or "Trace".
// The build output keeps its own channel, the log prefixes would cut its lines apart.
const log = vscode.window.createOutputChannel('SoT for Arduino (CLI)', { log: true });


// runProcess answers a failed build with false instead of an error
const logRun = async (args, run) => {
    const startTime = Date.now();

    try {
        const result = await run;
        const outcome = result === false ? 'failed after ' : '';

        log.debug(`arduino-cli ${args.join(' ')} → ${outcome}${formatDuration(startTime)}`);
        return result;
    } catch (error) {
        log.debug(`arduino-cli ${args.join(' ')} → failed after ${formatDuration(startTime)}`);
        throw error;
    }
};

// The monitor runs until it is closed, a duration would say nothing
const logStart = (args) => {
    log.debug(`arduino-cli ${args.join(' ')} → started`);
};

const formatDuration = (startTime) => {
    const seconds = (Date.now() - startTime) / 1000;

    return `${seconds.toFixed(1)} s`;
};

module.exports = {
    log,
    logRun,
    logStart,
};
