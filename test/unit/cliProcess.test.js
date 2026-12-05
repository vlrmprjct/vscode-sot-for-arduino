'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { stub, check, src } = require('../support/toolkit');
const { createTempDir } = require('../support/helpers');


// Started from the VS Code debugger, the child process also reports "Debugger attached." on stderr
const splitCharacterStaysWhole = async () => {
    const dir = createTempDir('sot-utf8-');
    const scriptFile = path.join(dir, 'split.js');
    const outputTexts = [];
    const splitScript = [
        'process.stdout.write(Buffer.from([0xC3]));',
        'setTimeout(() => process.stdout.write(Buffer.from([0xA4])), 50);',
    ];
    const cli = src('cli/cli.js');

    fs.writeFileSync(scriptFile, splitScript.join('\n'));
    stub(cli.output, 'append', (text) => outputTexts.push(text));
    await cli.runShellCommand(`"${process.execPath}" "${scriptFile}"`, dir);

    const outputText = outputTexts.join('');
    const isWhole = outputText.includes('ä') && !outputText.includes('�');

    check('ä split between two chunks stays whole', isWhole, outputTexts.join('|'));
};

const isProcessRunning = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

const waitForProcessEnd = async (pid) => {
    for (let attempt = 0; attempt < 50 && isProcessRunning(pid); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
};

const stopEndsTheWholeTree = async () => {
    const childScript = 'setInterval(() => { }, 1000)';
    const parentScript = [
        "const { spawn } = require('child_process');",
        `const child = spawn(process.execPath, ['-e', '${childScript}'], { stdio: 'ignore' });`,
        'console.log(child.pid);',
        'setInterval(() => { }, 1000);',
    ];
    const parentArgs = ['-e', parentScript.join('\n')];
    const parentProcess = childProcess.spawn(process.execPath, parentArgs);
    const pidOutput = await new Promise((resolve) => parentProcess.stdout.once('data', resolve));
    const childPid = Number.parseInt(String(pidOutput), 10);

    src('cli/cli.js').stopProcess(parentProcess);
    await waitForProcessEnd(childPid);

    const isChildRunning = isProcessRunning(childPid);

    check('stop ends arduino-cli together with its tools (Windows)', !isChildRunning, childPid);

    if (isChildRunning) {
        process.kill(childPid);
    }
};

// On Linux and macOS a hook "make && cp …" runs in /bin/sh, stopping only the shell would leave make running
const processGroupOnLinux = () => {
    const cliProcess = src('cli/cliProcess.js');
    const spawnOptions = [];
    const groupSignals = [];
    const fakeStream = { setEncoding: () => { } };
    const startedProcess = {
        pid: 4321,
        isKilled: false,
        kill: () => {
            startedProcess.isKilled = true;
        },
    };

    stub(childProcess, 'spawn', (command, args, options) => {
        spawnOptions.push(options);
        return {
            stdout: fakeStream,
            stderr: fakeStream,
        };
    });
    stub(process, 'kill', (pid) => {
        groupSignals.push(pid);
    });

    cliProcess.spawnTextProcess('make', [], { shell: true }, 'linux');
    cliProcess.spawnTextProcess('arduino-cli', [], {}, 'win32');

    const [linuxOptions, windowsOptions] = spawnOptions;

    check('Linux: own process group', linuxOptions.detached === true && linuxOptions.shell === true);
    check('Windows: no own group, it would open a console window', windowsOptions.detached === false);

    cliProcess.stopProcess(startedProcess, 'linux');

    const isGroupStopped = groupSignals.join() === '-4321' && !startedProcess.isKilled;

    check('Linux: stop ends the whole group', isGroupStopped, groupSignals);

    stub(process, 'kill', () => {
        throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
    });
    cliProcess.stopProcess(startedProcess, 'linux');

    check('Linux: process without own group ends by itself', startedProcess.isKilled);
};

const WINDOWS_ONLY_TESTS = process.platform === 'win32'
    ? [['stop ends the whole process tree', stopEndsTheWholeTree]]
    : [];

module.exports = [
    ['split character stays whole', splitCharacterStaysWhole],
    ['process group on Linux and macOS', processGroupOnLinux],
    ...WINDOWS_ONLY_TESTS,
];
