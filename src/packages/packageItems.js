'use strict';

const vscode = require('vscode');
const { isNewer } = require('../common/versions');

const { l10n } = vscode;

const SEARCH_GROUP_KEY = 'search';
const RANK_EXACT_NAME = 0;
const RANK_NAME_START = 1;
const RANK_NAME_PART = 2;
const RANK_DESCRIPTION_ONLY = 3;


const createGroupItem = (key, label, description, isCollapsed = false) => {
    const collapsibleState = isCollapsed
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.Expanded;

    const item = new vscode.TreeItem(label, collapsibleState);

    item.id = key;
    item.key = key;
    item.description = description;
    item.contextValue = key === SEARCH_GROUP_KEY ? 'search' : 'group';

    return item;
};

const createPackageItem = (pkg, scope, busyText) => {
    const appearance = getAppearance(pkg, busyText);
    const item = new vscode.TreeItem(pkg.label);

    item.id = `${scope}:${pkg.id}`;
    item.pkg = pkg;
    item.tooltip = createTooltip(pkg);
    item.description = appearance.description;
    item.iconPath = appearance.iconPath;
    item.contextValue = appearance.contextValue;

    return item;
};

const formatGroupDescription = (packages) => {
    const updateCount = packages.filter((pkg) => pkg.update).length;

    if (updateCount === 0) {
        return String(packages.length);
    }

    return `${packages.length}, ${formatUpdateCount(updateCount)}`;
};

const formatUpdateCount = (updateCount) => {
    if (updateCount === 1) {
        return l10n.t('1 update');
    }

    return l10n.t('{0} updates', updateCount);
};

const mergeInstalledState = (searchHit, installedPackage) => {
    if (!installedPackage) {
        return searchHit;
    }

    const hasUpdate = isNewer(searchHit.latest, installedPackage.version);

    return {
        ...searchHit,
        version: installedPackage.version,
        builtin: installedPackage.builtin,
        update: hasUpdate ? searchHit.latest : '',
    };
};

const compareByRelevance = (query) => {
    return (left, right) => {
        const rankDifference = getRelevanceRank(left, query) - getRelevanceRank(right, query);

        return rankDifference || compareByName(left, right);
    };
};

const compareByUpdateThenName = (left, right) => {
    const updateDifference = Number(Boolean(right.update)) - Number(Boolean(left.update));

    return updateDifference || compareByName(left, right);
};


const compareByName = (left, right) => {
    return left.label.localeCompare(right.label);
};

const getRelevanceRank = (pkg, query) => {
    const lowerQuery = query.toLowerCase();
    const packageNames = [
        pkg.label,
        pkg.id,
    ];
    const names = packageNames.map((name) => name.toLowerCase());

    if (names.includes(lowerQuery)) {
        return RANK_EXACT_NAME;
    }

    if (names.some((name) => name.startsWith(lowerQuery))) {
        return RANK_NAME_START;
    }

    if (names.some((name) => name.includes(lowerQuery))) {
        return RANK_NAME_PART;
    }

    return RANK_DESCRIPTION_ONLY;
};

// contextValue "<kind>.<state>" controls the buttons (package.json, menus): built-in packages can only be updated
const getAppearance = (pkg, busyText) => {
    const state = getPackageState(pkg, busyText);
    const look = getStateLook(state, pkg, busyText);
    const kind = pkg.builtin ? 'builtin' : 'pkg';
    const iconColor = look.color ? new vscode.ThemeColor(look.color) : undefined;

    return {
        description: look.text,
        iconPath: new vscode.ThemeIcon(look.icon, iconColor),
        contextValue: `${kind}.${state}`,
    };
};

const getPackageState = (pkg, busyText) => {
    if (busyText) {
        return 'busy';
    }

    if (!pkg.version) {
        return 'available';
    }

    if (pkg.update) {
        return 'updatable';
    }

    return 'installed';
};

const getStateLook = (state, pkg, busyText) => {
    const looks = {
        busy: {
            text: busyText,
            icon: 'loading~spin',
        },
        available: {
            text: pkg.latest,
            icon: 'circle-large-outline',
        },
        updatable: {
            text: `${pkg.version} → ${pkg.update}`,
            icon: 'arrow-up',
            color: 'charts.blue',
        },
        installed: {
            text: pkg.version,
            icon: pkg.builtin ? 'package' : 'check',
        },
    };

    return looks[state];
};

const createTooltip = (pkg) => {
    const version = pkg.version || pkg.latest || '';
    const markdown = new vscode.MarkdownString(`**${pkg.label}** ${version}\n\n`);
    const detailLines = (pkg.detailLines ?? []).filter(Boolean);

    for (const line of detailLines) {
        const isLink = /^https?:\/\//.test(line);

        if (isLink) {
            markdown.appendMarkdown(`[${line}](${line})\n\n`);
        } else {
            markdown.appendText(`${line}\n\n`);
        }
    }

    return markdown;
};

module.exports = {
    SEARCH_GROUP_KEY,
    createGroupItem,
    createPackageItem,
    formatGroupDescription,
    formatUpdateCount,
    mergeInstalledState,
    compareByRelevance,
    compareByUpdateThenName,
};
