'use strict';

const vscode = require('vscode');
const sotSetup = require('../setup/sotSetup');
const arduinoImport = require('../ide/arduinoImport');
const { createCommandHandler } = require('../common/commandFlow');
const { isSettingChanged } = require('../common/settings');
const { PackageView } = require('./packageView');
const { boardSource } = require('./boardSource');
const { librarySource } = require('./librarySource');
const packageActions = require('./packageActions');

const PACKAGE_ACTIONS = {
    install: packageActions.installPackage,
    update: packageActions.updatePackage,
    remove: packageActions.removePackage,
    version: packageActions.selectPackageVersion,
};


const registerPackageViews = (context, notifyBoardsChanged) => {
    const views = {
        core: new PackageView(boardSource, context.globalState, notifyBoardsChanged),
        lib: new PackageView(librarySource, context.globalState),
    };

    const addCommand = (name, commandFunction) => {
        const commandHandler = createCommandHandler(commandFunction);

        context.subscriptions.push(vscode.commands.registerCommand(name, commandHandler));
    };

    for (const [key, view] of Object.entries(views)) {
        addCommand(`arduinoSot.${key}.search`, () => view.showSearch());
        addCommand(`arduinoSot.${key}.refresh`, () => view.refreshCatalog());
        addCommand(`arduinoSot.${key}.updateAll`, () => packageActions.updateAllPackages(view));

        context.subscriptions.push(view.treeView);
    }

    addCommand('arduinoSot.pkg.clearSearch', (item) => item.owner.clearSearch());

    for (const [action, runAction] of Object.entries(PACKAGE_ACTIONS)) {
        addCommand(`arduinoSot.pkg.${action}`, (item) => runAction(item.owner, item.pkg));
    }

    const resetAllViews = (resetOptions) => {
        for (const view of Object.values(views)) {
            view.resetView(resetOptions);
        }
    };

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((change) => {
            if (isSettingChanged(change, 'root')) {
                resetAllViews({ isCatalogFresh: false });
            }
        }),
        sotSetup.onDidSetup(() => {
            resetAllViews({ isCatalogFresh: true });
        }),
        arduinoImport.onDidImport((viewKey) => {
            views[viewKey].reloadInstalledPackages();
        }),
    );

    return views;
};

module.exports = {
    registerPackageViews,
};
