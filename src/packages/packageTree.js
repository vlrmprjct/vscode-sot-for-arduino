'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const packageItems = require('./packageItems');

const { l10n } = vscode;

const SEARCH_GROUP_KEY = 'search';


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
            SEARCH_GROUP_KEY,
            l10n.t('Search "{0}"', view.searchQuery),
            l10n.t('{0} results', view.searchResults.length),
        ));
    }

    const visibleGroups = view.groups.filter((group) => !group.hideEmpty || group.items.length > 0);

    for (const group of visibleGroups) {
        groupItems.push(packageItems.createGroupItem(
            group.key,
            group.label,
            packageItems.formatGroupDescription(group.items),
            group.collapsed,
        ));
    }

    return groupItems;
};

const createPackageItems = (view, groupKey) => {
    const packages = getPackagesOfGroup(view, groupKey);

    return packages.map((pkg) => {
        return packageItems.createPackageItem(pkg, groupKey, view.busyTextById.get(pkg.id));
    });
};

const getPackagesOfGroup = (view, groupKey) => {
    if (groupKey === SEARCH_GROUP_KEY) {
        return view.searchResults.map((searchHit) => {
            const installedPackage = view.findInstalledPackage(searchHit.id);

            return packageItems.mergeInstalledState(searchHit, installedPackage);
        });
    }

    const group = view.groups?.find((candidate) => candidate.key === groupKey);

    return group?.items ?? [];
};

module.exports = {
    createTreeItems,
};
