'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const { MonitorConsole } = require('./monitorConsole');
const { formatTerminalLines, formatDim, formatRed } = require('./terminalText');

const { l10n } = vscode;

const MAX_PROCESS_END_WAIT_MILLISECONDS = 3000;


class MonitorSession {
    constructor({ project, args, header, onEnded }) {
        this.project = project;
        this.args = args;
        this.header = header;
        this.onEnded = onEnded;
        this.process = null;
        this.isStopped = false;
        this.processEnded = Promise.resolve();
        this.terminalOutput = new vscode.EventEmitter();
        this.monitorConsole = new MonitorConsole({
            write: (text) => {
                this.terminalOutput.fire(text);
            },
            placeholder: l10n.t('Message to the board, Enter sends'),
            send: (line) => {
                this.process.stdin.write(line);
            },
        });
        this.terminal = vscode.window.createTerminal({
            name: l10n.t('Monitor {0}', project.config.port),
            pty: this.createPseudoterminal(),
        });
    }

    get isRunning() {
        return !this.isStopped;
    }

    show() {
        this.terminal.show(true);
    }

    stop() {
        this.isStopped = true;
        this.stopProcess();
    }

    dispose() {
        this.terminal.dispose();
        this.terminalOutput.dispose();
    }

    // Windows frees the port only when the process is gone, which is a moment after taskkill returns
    waitForEnd() {
        const timeout = new Promise((resolve) => {
            setTimeout(resolve, MAX_PROCESS_END_WAIT_MILLISECONDS).unref();
        });

        return Promise.race([
            this.processEnded,
            timeout,
        ]);
    }

    // VS Code opens the terminal a moment after it was created, an upload can have taken the port meanwhile
    createPseudoterminal() {
        return {
            onDidWrite: this.terminalOutput.event,

            open: (initialDimensions) => {
                const { isStopped: isStoppedBeforeOpen } = this;

                this.monitorConsole.start(initialDimensions?.rows);
                this.monitorConsole.showOutput(`${formatDim(this.header)}\r\n`);

                if (isStoppedBeforeOpen) {
                    this.showEnd(null);
                    return;
                }

                this.startProcess();
            },

            setDimensions: (dimensions) => {
                this.monitorConsole.resize(dimensions.rows);
            },

            close: () => {
                this.stopProcess();
            },

            handleInput: (input) => {
                if (this.process) {
                    this.monitorConsole.typeKeys(input);
                }
            },
        };
    }

    stopProcess() {
        if (this.process) {
            cli.stopProcess(this.process);
        }
    }

    // Without the error listeners a failed start or a write to an ended process would crash the extension host
    startProcess() {
        const { showOutput } = this.monitorConsole;
        const monitorProcess = cli.spawnCli(this.args);

        this.process = monitorProcess;
        this.processEnded = new Promise((resolve) => {
            monitorProcess.on('close', resolve);
        });

        monitorProcess.stdout.on('data', (text) => {
            showOutput(formatTerminalLines(text));
        });

        monitorProcess.stderr.on('data', (text) => {
            showOutput(formatRed(formatTerminalLines(text)));
        });

        const showProcessError = (error) => {
            showOutput(formatRed(`\r\n${error.message}\r\n`));
        };

        monitorProcess.on('error', showProcessError);
        monitorProcess.stdin.on('error', showProcessError);

        monitorProcess.on('close', (exitCode) => {
            this.showEnd(exitCode);
            this.process = null;
            this.isStopped = true;
            this.onEnded(this);
        });
    }

    showEnd(exitCode) {
        const message = exitCode ? l10n.t('[Monitor stopped, code {0}]', exitCode) : l10n.t('[Monitor stopped]');

        this.monitorConsole.showOutput(`\r\n${formatDim(message)}\r\n`);
        this.monitorConsole.stop();
    }
}

module.exports = {
    MonitorSession,
};
