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

// Decoded as a stream, a character split between two chunks (ä, °) stays whole.
// On Linux and macOS the process leads its own process group, so stopProcess can end its tools as well.
// On Windows "detached" would open a console window.
const spawnTextProcess = (command, args, options, platform = process.platform) => {
    const groupOptions = {
        ...options,
        detached: platform !== 'win32',
    };
    const textProcess = childProcess.spawn(command, args, groupOptions);

    textProcess.stdout.setEncoding('utf8');
    textProcess.stderr.setEncoding('utf8');

    return textProcess;
};

// kill() ends only the process itself, its tools (avrdude, board discoveries, make of a hook) would keep running
const stopProcess = (runningProcess, platform = process.platform) => {
    if (!runningProcess.pid) {
        runningProcess.kill();
        return;
    }

    const stopProcessTree = platform === 'win32' ? stopWindowsProcessTree : stopProcessGroup;

    stopProcessTree(runningProcess);
};

// Only a process of spawnTextProcess leads a group, a query of execFile ends by itself
const stopProcessGroup = (runningProcess) => {
    try {
        process.kill(-runningProcess.pid);
    } catch {
        runningProcess.kill();
    }
};

const stopWindowsProcessTree = (runningProcess) => {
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
