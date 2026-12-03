'use strict';

const { state } = require('./toolkit');

const createDisposable = () => {
    return {
        dispose: () => { },
    };
};

const subscribeNowhere = () => {
    return createDisposable();
};

const answerDialog = async (message, ...optionsAndButtons) => {
    state.said.push(message);

    const buttons = optionsAndButtons.filter((entry) => typeof entry === 'string');
    const isModal = optionsAndButtons.some((entry) => entry?.modal);

    if (state.answers.length > 0) {
        return state.answers.shift();
    }

    return isModal ? buttons[0] : waitForever();
};

// A notification can slide away unseen and never be answered, code that awaits it would hang
const waitForever = () => {
    return new Promise(() => { });
};

const createEditor = (file) => {
    if (!file) {
        return undefined;
    }

    return {
        document: {
            uri: {
                scheme: 'file',
                fsPath: file,
            },
            fileName: file,
        },
    };
};

const createStatusBarItem = (id, alignment, priority) => {
    const item = {
        id,
        alignment,
        priority,
        shown: false,
        isDisposed: false,
        show: () => {
            item.shown = true;
        },
        hide: () => {
            item.shown = false;
        },
        dispose: () => {
            item.isDisposed = true;
        },
    };

    state.statusItems.push(item);

    return item;
};

const createTreeView = (id) => {
    const visibilityListeners = [];
    const treeView = {
        onDidChangeVisibility: (listener) => {
            visibilityListeners.push(listener);
            return createDisposable();
        },
        visible: !state.hiddenTreeViews.includes(id),
        isDisposed: false,
        setVisible: (isVisible) => {
            treeView.visible = isVisible;
            visibilityListeners.forEach((listener) => listener({ visible: isVisible }));
        },
        dispose: () => {
            treeView.isDisposed = true;
        },
    };

    state.treeViews[id] = treeView;

    return treeView;
};

const createTerminal = (options) => {
    const terminal = {
        name: options.name,
        options,
        isDisposed: false,
        shownText: '',
        sentTexts: [],
        show: () => {
            options.pty?.open();
        },
        dispose: () => {
            terminal.isDisposed = true;
            options.pty?.close();
        },
        sendText: (text) => {
            terminal.sentTexts.push(text);
        },
    };

    options.pty?.onDidWrite((text) => {
        terminal.shownText += text;
    });

    state.terminals.push(terminal);

    return terminal;
};

const showQuickPick = async (choices) => {
    const wantedLabel = state.answers.shift();

    return choices.find((choice) => choice.label === wantedLabel);
};

const createQuickPick = () => {
    const handlers = {};

    const quickPick = {
        items: [],
        activeItems: [],
        selectedItems: [],
        onDidAccept: (handler) => {
            handlers.accept = handler;
        },
        onDidHide: (handler) => {
            handlers.hide = handler;
        },
        show: () => {
            quickPick.opened = {
                items: [...quickPick.items],
                activeItems: [...quickPick.activeItems],
                busy: quickPick.busy,
            };

            state.quickPicks.push(quickPick);
            setTimeout(() => answerQuickPick(quickPick, handlers), 0);
        },
        hide: () => {
            handlers.hide();
        },
        dispose: () => { },
    };

    return quickPick;
};

const answerQuickPick = (quickPick, handlers) => {
    const wantedLabel = state.answers.shift();
    const wantedItem = quickPick.items.find((item) => item.label === wantedLabel);

    if (!wantedItem) {
        quickPick.hide();
        return;
    }

    quickPick.selectedItems = [wantedItem];
    handlers.accept();
};

const createDiagnosticCollection = () => {
    const entries = new Map();
    const changeEntries = (change) => {
        change();
        showProblemsOfAllCollections();
    };

    state.diagnosticCollections.push(entries);

    return {
        set: (uri, diagnostics) => changeEntries(() => entries.set(uri.fsPath, diagnostics)),
        delete: (uri) => changeEntries(() => entries.delete(uri.fsPath)),
        clear: () => changeEntries(() => entries.clear()),
        dispose: () => changeEntries(() => entries.clear()),
    };
};

const showProblemsOfAllCollections = () => {
    state.problems.clear();

    for (const entries of state.diagnosticCollections) {
        for (const [file, diagnostics] of entries) {
            state.problems.set(file, [
                ...(state.problems.get(file) ?? []),
                ...diagnostics,
            ]);
        }
    }
};

module.exports = {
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
};
