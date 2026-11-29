'use strict';

const vscode = require('vscode');
const childProcess = require('child_process');


// Node reports a failed start with "error" and then "close", the first one settles the promise
const runProcess = ({ command, args, options, onText, cancellationToken }) => {
    return new Promise((resolve, reject) => {
        const runningProcess = spawnTextProcess(command, args, options);
        const cancelSubscription = cancellationToken?.onCancellationRequested(() => {
            stopProcess(runningProcess);
        });

        const finish = ({ isSuccessful }) => {
            cancelSubscription?.dispose();

            if (cancellationToken?.isCancellationRequested) {
                reject(new vscode.CancellationError());
                return;
            }

            resolve(isSuccessful);
        };

        runningProcess.stdout.on('data', onText);
        runningProcess.stderr.on('data', onText);

        runningProcess.on('error', (error) => {
            onText(`${error.message}\n`);
            finish({ isSuccessful: false });
        });

        runningProcess.on('close', (exitCode) => {
            finish({ isSuccessful: exitCode === 0 });
        });
    });
};

// Decoded as a stream, a character split between two chunks (ä, °) stays whole
const spawnTextProcess = (command, args, options) => {
    const textProcess = childProcess.spawn(command, args, options);

    textProcess.stdout.setEncoding('utf8');
    textProcess.stderr.setEncoding('utf8');

    return textProcess;
};

// On Windows kill() ends only the process itself, its tools (avrdude, board discoveries) would keep running
const stopProcess = (runningProcess) => {
    const isWindowsProcess = process.platform === 'win32' && runningProcess.pid;

    if (!isWindowsProcess) {
        runningProcess.kill();
        return;
    }

    const taskkillArgs = [
        '/PID',
        String(runningProcess.pid),
        '/T',
        '/F',
    ];

    childProcess.execFile('taskkill', taskkillArgs, { windowsHide: true }, ignoreError);
};

const ignoreError = () => { };

module.exports = {
    runProcess,
    spawnTextProcess,
    stopProcess,
};
