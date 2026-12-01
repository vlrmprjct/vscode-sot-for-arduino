'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const packageItems = require('./packageItems');

const { l10n } = vscode;



const createTreeItems = (view, groupItem) => {
    const treeItems = groupItem ? createPackageItems(view, groupItem.key) : createGroupItems(view);

    for (const item of treeItems) {
        item.owner = view;
    }

    return treeItems;
};


// Without items VS Code shows the welcome text (package.json, viewsWelcome)
const createGroupItems = (view) => {
    const hasPackages = Boolean(cli.getRoot()) && Boolean(view.groups);

    if (!hasPackages) {
        return [];
    }

    const groupItems = [];

    if (view.searchResults) {
        groupItems.push(packageItems.createGroupItem(
            packageItems.SEARCH_GROUP_KEY,
            l10n.t('Search "{0}"', view.searchQuery),
            l10n.t('{0} results', view.searchResults.length),
        ));
    }

    const updatePackages = getUpdatePackages(view);

    if (updatePackages.length > 0) {
        groupItems.push(packageItems.createGroupItem(
            packageItems.UPDATES_GROUP_KEY,
            l10n.t('Updates'),
            packageItems.formatGroupDescription(updatePackages),
        ));
    }

    for (const group of view.groups) {
        const packages = getPackagesOfGroup(view, group.key);
        const isVisible = !group.hideEmpty || packages.length > 0;

        if (isVisible) {
            groupItems.push(packageItems.createGroupItem(
                group.key,
                group.label,
                packageItems.formatGroupDescription(packages),
                group.collapsed,
            ));
        }
    }

    return groupItems;
};

const createPackageItems = (view, groupKey) => {
    const packages = getPackagesOfGroup(view, groupKey);

    return packages.map((pkg) => {
        const itemState = {
            busyText: view.busyTextById.get(pkg.id),
            isUpdated: view.isUpdated(pkg),
        };

        return packageItems.createPackageItem(pkg, groupKey, itemState);
    });
};

const getPackagesOfGroup = (view, groupKey) => {
    if (groupKey === packageItems.SEARCH_GROUP_KEY) {
        return view.searchResults.map((searchHit) => {
            const installedPackage = view.findInstalledPackage(searchHit.id);

            return packageItems.mergeInstalledState(searchHit, installedPackage);
        });
    }

    if (groupKey === packageItems.UPDATES_GROUP_KEY) {
        return getUpdatePackages(view);
    }

    const group = view.groups?.find((candidate) => candidate.key === groupKey);
    const packages = group?.items ?? [];

    return packages.filter((pkg) => !view.belongsToUpdates(pkg));
};

const getUpdatePackages = (view) => {
    return view.getAllPackages().filter((pkg) => view.belongsToUpdates(pkg));
};

module.exports = {
    createTreeItems,
};
