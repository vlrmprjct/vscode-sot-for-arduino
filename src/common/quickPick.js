'use strict';

const vscode = require('vscode');
const { requireAnswer } = require('./commandFlow');

const { l10n } = vscode;


const showQuickPickOrCancel = async (items, title) => {
    const choice = await vscode.window.showQuickPick(items, { title });

    return requireAnswer(choice);
};

const showLiveQuickPick = ({ items, loadItems, emptyText, ...options }) => {
    return new Promise((resolve, reject) => {
        const quickPick = vscode.window.createQuickPick();

        Object.assign(quickPick, options);
        quickPick.items = items;
        quickPick.busy = true;
        quickPick.placeholder = l10n.t('Searching for connected boards…');

        quickPick.onDidAccept(() => {
            const [selectedItem] = quickPick.selectedItems;

            if (selectedItem) {
                resolve(selectedItem);
            }

            quickPick.hide();
        });

        quickPick.onDidHide(() => {
            quickPick.dispose();
            reject(new vscode.CancellationError());
        });

        updateWithLoadedItems(quickPick, loadItems, emptyText);
        quickPick.show();
    });
};

const updateWithLoadedItems = async (quickPick, loadItems, emptyText) => {
    try {
        const loadedItems = await loadItems();

        quickPick.items = loadedItems;
        quickPick.placeholder = loadedItems.length > 0 ? '' : emptyText;
    } catch (error) {
        quickPick.placeholder = error.message;
    } finally {
        quickPick.busy = false;
    }
};

const createSeparator = () => {
    return {
        label: '',
        kind: vscode.QuickPickItemKind.Separator,
    };
};

module.exports = {
    createSeparator,
    showQuickPickOrCancel,
    showLiveQuickPick,
};
