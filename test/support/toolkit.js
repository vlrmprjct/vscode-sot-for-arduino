'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const EXTENSION_DIR = path.resolve(__dirname, '..', '..');
const SOURCE_DIR = path.join(EXTENSION_DIR, 'src');

const state = {};
const stubs = [];
let failureCount = 0;
let checkCount = 0;


const resetState = () => {
    Object.assign(state, {
        root: '',
        buildOutput: 'normal',
        monitorTimestamp: false,
        newSketchFolder: '',
        oldExtensionUrls: undefined,
        monitorLineEnding: 'lf',
        statusBar: 'full',
        statusBarAlignment: 'left',
        statusBarColor: true,
        configurationListeners: [],
        activeFile: '',
        answers: [],
        said: [],
        registered: new Map(),
        contextKeys: {},
        statusItems: [],
        treeViews: {},
        treeErrors: [],
        hiddenTreeViews: [],
        quickPicks: [],
        problems: new Map(),
        diagnosticCollections: [],
        executedCommands: [],
        terminals: [],
        openedFiles: [],
        workspaceFolders: [],
        workspaceFile: undefined,
        arduinoFiles: [],
        enabledExtensions: [],
        editorListeners: [],
        fileWatchers: [],
        logWarnings: [],
    });
};

const stub = (target, key, replacement) => {
    stubs.push({ target, key, original: target[key], hadKey: key in target });
    target[key] = replacement;
};

// An environment variable set to undefined would hold the text "undefined", a missing one has to be deleted again
const restoreStubs = () => {
    while (stubs.length > 0) {
        const { target, key, original, hadKey } = stubs.pop();

        if (hadKey) {
            target[key] = original;
        } else {
            delete target[key];
        }
    }
};

const check = (name, isOk, detail = '') => {
    checkCount += 1;

    if (!isOk) {
        failureCount += 1;
    }

    const status = isOk ? 'ok  ' : 'FAIL';
    const detailText = detail ? `  (${detail})` : '';

    console.log(`    ${status} ${name}${detailText}`);
};

// kind: change, create or delete, reported to every file watcher like VS Code does for a change outside
const fileChanged = (kind, file) => {
    const uri = {
        fsPath: file,
        scheme: 'file',
    };

    for (const watcher of state.fileWatchers) {
        watcher.listeners[kind].forEach((listener) => listener(uri));
    }
};

const changeSettings = (changedSettings) => {
    Object.assign(state, changedSettings);

    const change = {
        affectsConfiguration: (section) => {
            return Object.keys(changedSettings).some((key) => section === `arduinoSot.${key}`);
        },
    };

    for (const listener of state.configurationListeners) {
        listener(change);
    }
};

const getFailureCount = () => {
    return failureCount;
};

const getCheckCount = () => {
    return checkCount;
};

const src = (file) => {
    return require(path.join(SOURCE_DIR, file));
};

const restartExtension = () => {
    const loadedModules = Object.keys(require.cache).filter((file) => file.startsWith(SOURCE_DIR));

    for (const file of loadedModules) {
        delete require.cache[file];
    }
};

const createMemento = () => {
    const values = new Map();

    return {
        get: (key) => {
            return values.get(key);
        },
        update: async (key, value) => {
            values.set(key, JSON.parse(JSON.stringify(value)));
        },
    };
};

const createContext = () => {
    return {
        subscriptions: [],
        workspaceState: createMemento(),
        globalState: createMemento(),
    };
};

const findSotFolder = () => {
    if (process.env.ARDUINO_SOT) {
        return process.env.ARDUINO_SOT;
    }

    const userDataDir = process.env.APPDATA || path.join(os.homedir(), '.config');
    const settingsFile = path.join(userDataDir, 'Code', 'User', 'settings.json');

    if (!fs.existsSync(settingsFile)) {
        return '';
    }

    const settings = fs.readFileSync(settingsFile, 'utf8');
    const rootMatch = settings.match(/"arduinoSot\.root"\s*:\s*"(?<root>(?:\\.|[^"\\])*)"/);

    return rootMatch ? JSON.parse(`"${rootMatch.groups.root}"`) : '';
};

resetState();

module.exports = {
    EXTENSION_DIR,
    state,
    resetState,
    stub,
    restoreStubs,
    check,
    changeSettings,
    fileChanged,
    getFailureCount,
    getCheckCount,
    src,
    restartExtension,
    createMemento,
    createContext,
    findSotFolder,
};
