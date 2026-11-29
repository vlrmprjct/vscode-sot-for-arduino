'use strict';

const vscode = require('vscode');
const { requireAnswer } = require('./commandFlow');

const { l10n } = vscode;


const showQuickPickOrCancel = async (items, title) => {
    const choice = await vscode.window.showQuickPick(items, { title });

    return requireAnswer(choice);
};

const showLiveQuickPick = ({ items, loadItems, emptyText, isCurrent = () => false, ...options }) => {
    return new Promise((resolve, reject) => {
        const quickPick = vscode.window.createQuickPick();

        Object.assign(quickPick, options);
        quickPick.items = items;
        highlightItem(quickPick, items.find(isCurrent));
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

        updateWithLoadedItems(quickPick, loadItems, emptyText, isCurrent);
        quickPick.show();
    });
};

// New items move the highlight to the first entry, an Enter in that moment would pick another board
const updateWithLoadedItems = async (quickPick, loadItems, emptyText, isCurrent) => {
    try {
        const loadedItems = await loadItems();
        const [activeItem] = quickPick.activeItems;
        const isActiveItem = (item) => item.label === activeItem?.label && item.description === activeItem?.description;
        const keptItem = loadedItems.find(isActiveItem) ?? loadedItems.find(isCurrent);

        quickPick.items = loadedItems;
        highlightItem(quickPick, keptItem);
        quickPick.placeholder = loadedItems.length > 0 ? '' : emptyText;
    } catch (error) {
        quickPick.placeholder = error.message;
    } finally {
        quickPick.busy = false;
    }
};

const highlightItem = (quickPick, item) => {
    quickPick.activeItems = item ? [item] : [];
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
