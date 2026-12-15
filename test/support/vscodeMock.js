'use strict';

const Module = require('module');
const path = require('path');
const { state, changeSettings } = require('./toolkit');
const {
    createDisposable,
    subscribeNowhere,
    answerDialog,
    createEditor,
    createStatusBarItem,
    createTreeView,
    createTerminal,
    showQuickPick,
    createQuickPick,
    createDiagnosticCollection,
} = require('./vscodeWindowMock');

// Like the real one: a subscription can be ended on its own, dispose() ends all of them
class EventEmitter {
    constructor() {
        this.listeners = [];

        this.event = (listener) => {
            this.listeners.push(listener);

            return {
                dispose: () => {
                    this.listeners = this.listeners.filter((subscribed) => subscribed !== listener);
                },
            };
        };
    }

    fire(value) {
        for (const listener of [...this.listeners]) {
            listener(value);
        }
    }

    dispose() {
        this.listeners = [];
    }
}

const getWorkspaceFolder = (uri) => {
    const containingFolders = state.workspaceFolders.filter((folder) => isInside(uri.fsPath, folder.uri.fsPath));
    const byDepth = containingFolders.sort((first, second) => second.uri.fsPath.length - first.uri.fsPath.length);

    return byDepth[0];
};

const isInside = (file, folder) => {
    const relativePath = path.relative(folder, file);

    return !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
};

const translate = (text, ...args) => {
    return text.replace(/\{(\d+)\}/g, (placeholder, index) => args[index]);
};

const executeCommand = async (command, key, value) => {
    if (command === 'setContext') {
        state.contextKeys[key] = value;
        return;
    }

    state.executedCommands.push({
        command,
        args: [
            key,
            value,
        ],
    });
};

const updateWorkspaceFolders = (start, deleteCount, ...addedFolders) => {
    state.workspaceFolders.splice(start, deleteCount, ...addedFolders);
    return true;
};

// A test reports a file change with fileChanged() (toolkit.js), like VS Code for a file changed outside
const createFileSystemWatcher = (pattern) => {
    const listeners = {
        change: [],
        create: [],
        delete: [],
    };
    const subscribeTo = (kind) => {
        return (listener) => {
            listeners[kind].push(listener);
            return createDisposable();
        };
    };
    const watcher = {
        pattern,
        listeners,
        onDidChange: subscribeTo('change'),
        onDidCreate: subscribeTo('create'),
        onDidDelete: subscribeTo('delete'),
        dispose: () => { },
    };

    state.fileWatchers.push(watcher);

    return watcher;
};

const registerCommand = (name, handler) => {
    state.registered.set(name, handler);

    return createDisposable();
};

const getConfiguration = () => {
    const settings = {
        root: state.root,
        defaultBaudrate: 115200,
        buildOutput: state.buildOutput,
        monitorTimestamp: state.monitorTimestamp,
        newSketchFolder: state.newSketchFolder,
        additionalUrls: state.oldExtensionUrls,
        monitorLineEnding: state.monitorLineEnding,
        statusBar: state.statusBar,
        statusBarAlignment: state.statusBarAlignment,
        statusBarColor: state.statusBarColor,
    };

    return {
        get: (key) => {
            return settings[key];
        },
        update: async (key, value) => {
            changeSettings({ [key]: value });
        },
    };
};


const vscode = {
    l10n: { t: translate },
    EventEmitter,
    CancellationError: class CancellationError extends Error {
        constructor() {
            super('Canceled');
        }
    },
    Uri: {
        file: (file) => {
            return {
                fsPath: file,
                scheme: 'file',
            };
        },
    },
    Range: class Range {
        constructor(startLine, startColumn, endLine, endColumn) {
            Object.assign(this, {
                startLine,
                startColumn,
                endLine,
                endColumn,
            });
        }
    },
    Diagnostic: class Diagnostic {
        constructor(range, message, severity) {
            Object.assign(this, {
                range,
                message,
                severity,
            });
        }
    },
    DiagnosticSeverity: {
        Error: 0,
        Warning: 1,
        Information: 2,
        Hint: 3,
    },
    languages: { createDiagnosticCollection },
    TreeItem: class TreeItem {
        constructor(label, collapsibleState) {
            this.label = label;
            this.collapsibleState = collapsibleState;
        }
    },
    TreeItemCollapsibleState: {
        None: 0,
        Collapsed: 1,
        Expanded: 2,
    },
    ThemeIcon: class ThemeIcon {
        constructor(id, color) {
            Object.assign(this, {
                id,
                color,
            });
        }
    },
    ThemeColor: class ThemeColor {
        constructor(id) {
            this.id = id;
        }
    },
    MarkdownString: class MarkdownString {
        constructor(text) {
            this.value = text || '';
        }

        appendMarkdown(text) {
            this.value += text;
        }

        appendText(text) {
            this.value += text;
        }
    },
    ProgressLocation: { Notification: 15 },
    StatusBarAlignment: {
        Left: 1,
        Right: 2,
    },
    ConfigurationTarget: { Global: 1 },
    QuickPickItemKind: { Separator: -1 },
    window: {
        createOutputChannel: () => {
            return {
                append: () => { },
                appendLine: () => { },
                debug: () => { },
                warn: (text) => {
                    state.logWarnings.push(text);
                },
                show: () => { },
                clear: () => { },
                dispose: () => { },
            };
        },
        createTreeView,
        createTerminal,
        createStatusBarItem,
        createQuickPick,
        withProgress: (options, task) => {
            const cancellationToken = {
                isCancellationRequested: false,
                onCancellationRequested: subscribeNowhere,
            };

            return task({ report: () => { } }, cancellationToken);
        },
        showWarningMessage: answerDialog,
        showInformationMessage: answerDialog,
        showErrorMessage: (message) => {
            state.said.push(`ERROR ${message}`);
        },
        showInputBox: async (options) => {
            state.inputBoxOptions = options;
            return state.answers.shift();
        },
        showQuickPick,
        showOpenDialog: async () => [{ fsPath: state.answers.shift() }],
        showSaveDialog: async (options) => {
            const answer = state.answers.shift();

            state.saveDialogOptions = options;
            return answer ? { fsPath: answer } : undefined;
        },
        showTextDocument: async (uri) => {
            state.openedFiles.push(uri.fsPath);
        },
        setStatusBarMessage: (text) => {
            state.statusMessages.push(text);
            return createDisposable();
        },
        onDidChangeActiveTextEditor: (listener) => {
            state.editorListeners.push(listener);
            return createDisposable();
        },
        onDidCloseTerminal: subscribeNowhere,
        get activeTextEditor() {
            return createEditor(state.activeFile);
        },
    },
    workspace: {
        getConfiguration,
        onDidChangeConfiguration: (listener) => {
            state.configurationListeners.push(listener);
            return createDisposable();
        },
        getWorkspaceFolder,
        createFileSystemWatcher,
        saveAll: async () => true,
        findFiles: async () => state.arduinoFiles,
        onDidChangeWorkspaceFolders: subscribeNowhere,
        updateWorkspaceFolders,
        get workspaceFolders() {
            return state.workspaceFolders;
        },
        get workspaceFile() {
            return state.workspaceFile;
        },
    },
    commands: {
        registerCommand,
        executeCommand,
    },
    extensions: {
        getExtension: (id) => state.enabledExtensions.find((enabledId) => enabledId === id),
    },
};


// Node calls this hook with the module loader as "this"
const { _resolveFilename: originalResolveFilename } = Module;

Module._resolveFilename = function resolveVscode(request, ...rest) {
    if (request === 'vscode') {
        return 'vscode';
    }

    return originalResolveFilename.call(this, request, ...rest);
};

require.cache.vscode = {
    id: 'vscode',
    loaded: true,
    exports: vscode,
};

module.exports = {
    vscode,
};
