'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const cliLock = require('../cli/cliLock');
const sotSetup = require('../setup/sotSetup');
const packageItems = require('./packageItems');
const packageTree = require('./packageTree');
const { requireAnswer } = require('../common/commandFlow');

const { l10n } = vscode;

const CATALOG_UPDATE_INTERVAL_MILLISECONDS = 24 * 60 * 60 * 1000;
// Every arduino-cli call loads all platforms, at the start an update check would slow down the port detection
const UPDATE_CHECK_INTERVAL_MILLISECONDS = 5 * 60 * 1000;


class PackageView {
    constructor(source, globalState, notifyPackagesChanged = () => { }) {
        this.source = source;
        this.globalStorage = globalState;
        this.notifyPackagesChanged = notifyPackagesChanged;

        this.groups = null;
        this.searchResults = null;
        this.searchQuery = '';
        this.busyTextByKey = new Map();
        this.updatedVersionByKey = new Map();
        this.runningLoad = null;
        this.runningLoadRoot = '';

        this.treeChanged = new vscode.EventEmitter();
        this.onDidChangeTreeData = this.treeChanged.event;
        this.treeView = vscode.window.createTreeView(source.viewId, { treeDataProvider: this });

        this.showCachedGroups();
        this.loadWhenShownEmpty();
        this.updateCheckTimer = setInterval(() => this.checkForUpdates(), UPDATE_CHECK_INTERVAL_MILLISECONDS);
    }

    dispose() {
        clearInterval(this.updateCheckTimer);
        this.visibilitySubscription.dispose();
        this.treeView.dispose();
        this.treeChanged.dispose();
    }

    get cacheKey() {
        return `cache.${this.source.key}`;
    }

    get catalogDateKey() {
        return `indexed.${this.source.key}`;
    }


    resetView({ isCatalogFresh = false } = {}) {
        this.groups = null;
        this.searchResults = null;
        this.updatedVersionByKey.clear();
        this.globalStorage.update(this.catalogDateKey, isCatalogFresh ? Date.now() : 0);
        this.showListState({
            updateCount: 0,
            hasBasicPackage: false,
        });
        this.treeChanged.fire();

        if (this.treeView.visible) {
            this.loadPackages();
        }
    }

    refreshCatalog() {
        this.globalStorage.update(this.catalogDateKey, 0);
        this.updatedVersionByKey.clear();

        return this.loadPackages();
    }

    loadPackages() {
        const isLoadOfOtherFolder = Boolean(this.runningLoad) && this.runningLoadRoot !== cli.getRoot();

        if (isLoadOfOtherFolder) {
            return this.runningLoad.then(() => this.loadPackages());
        }

        if (!this.runningLoad) {
            this.runningLoadRoot = cli.getRoot();
            this.showNotLoaded(false);
            this.runningLoad = this.runLoad().finally(() => {
                this.runningLoad = null;
                this.showNotLoaded(!this.groups);
            });
        }

        return this.runningLoad;
    }

    // Without a list VS Code shows the welcome text (package.json, viewsWelcome): "Loading …" or "not loaded"
    showNotLoaded(isNotLoaded) {
        vscode.commands.executeCommand('setContext', `arduinoSot.${this.source.key}.isNotLoaded`, isNotLoaded);
    }

    async loadInstalledPackages() {
        const root = cli.getRoot();
        const groups = await this.source.loadInstalledGroups();
        const isFolderUnchanged = root === cli.getRoot();

        if (!isFolderUnchanged) {
            return;
        }

        this.globalStorage.update(this.cacheKey, {
            root,
            groups,
        });

        this.showGroups(groups);
    }

    async showSearch() {
        const query = await vscode.window.showInputBox({
            prompt: l10n.t('Search {0}', this.source.noun),
            value: this.searchQuery,
            placeHolder: this.source.searchHint,
        });

        this.searchQuery = requireAnswer(query).trim();

        if (!this.searchQuery) {
            this.clearSearch();
            return;
        }

        if (!this.groups) {
            await this.loadPackages();
        }

        const { searchQuery } = this;
        const root = cli.getRoot();

        await this.showProgress(async () => {
            const searchHits = await this.source.searchPackages(searchQuery);
            const isCurrentSearch = searchQuery === this.searchQuery && root === cli.getRoot();

            if (isCurrentSearch) {
                this.searchResults = searchHits.sort(packageItems.compareByRelevance(searchQuery));
            }
        });

        this.treeChanged.fire();
    }

    clearSearch() {
        this.searchQuery = '';
        this.searchResults = null;
        this.treeChanged.fire();
    }

    getAllPackages() {
        const groups = this.groups ?? [];

        return groups.flatMap((group) => group.items);
    }

    getUpdatablePackages() {
        return this.getAllPackages().filter((pkg) => pkg.update);
    }

    // Updated packages stay in "Updates" until the view is refreshed, so the success stays visible
    rememberUpdate(pkg) {
        this.updatedVersionByKey.set(packageItems.getPackageKey(pkg), pkg.update);
    }

    isUpdated(pkg) {
        return this.updatedVersionByKey.get(packageItems.getPackageKey(pkg)) === pkg.version;
    }

    isInUpdates(pkg) {
        return Boolean(pkg.update) || this.isUpdated(pkg);
    }

    findInstalledPackage(id) {
        return this.getAllPackages().find((pkg) => pkg.id === id);
    }

    setBusy(pkg, busyText) {
        this.busyTextByKey.set(packageItems.getPackageKey(pkg), busyText);
        this.treeChanged.fire();
    }

    clearBusy(pkg) {
        this.busyTextByKey.delete(packageItems.getPackageKey(pkg));
        this.treeChanged.fire();
    }

    getBusyText(pkg) {
        return this.busyTextByKey.get(packageItems.getPackageKey(pkg));
    }

    showProgress(task) {
        return vscode.window.withProgress({ location: { viewId: this.source.viewId } }, task);
    }


    getTreeItem(item) {
        return item;
    }

    getChildren(groupItem) {
        return packageTree.createTreeItems(this, groupItem);
    }


    showCachedGroups() {
        const cached = this.globalStorage.get(this.cacheKey);

        if (cached?.root === cli.getRoot()) {
            this.showGroups(cached.groups);
        }
    }

    loadWhenShownEmpty() {
        const loadIfShownEmpty = () => {
            const isShownEmpty = this.treeView.visible && !this.groups;

            if (isShownEmpty) {
                this.loadPackages();
            }
        };

        this.visibilitySubscription = this.treeView.onDidChangeVisibility(loadIfShownEmpty);
        loadIfShownEmpty();
    }

    async checkForUpdates() {
        const isListShown = Boolean(this.groups);
        const isDue = isListShown && !this.runningLoad && !this.isCatalogUpToDate();

        if (isDue) {
            await this.showProgress(() => this.updateCatalog());
        }
    }

    async runLoad() {
        if (!cli.getRoot()) {
            return;
        }

        const isReady = await sotSetup.trySetup();

        if (!isReady) {
            return;
        }

        const installedBefore = this.getInstalledVersions();

        try {
            await this.showProgress(() => this.loadInstalledPackages());
        } catch (error) {
            vscode.window.showErrorMessage(`${this.source.noun}: ${error.message}`);
        }

        this.notifyIfInstalledChanged(installedBefore);

        if (this.isCatalogUpToDate()) {
            return;
        }

        this.showProgress(() => this.updateCatalog());
    }

    isCatalogUpToDate() {
        const lastUpdate = this.globalStorage.get(this.catalogDateKey) ?? 0;

        return Date.now() - lastUpdate < CATALOG_UPDATE_INTERVAL_MILLISECONDS;
    }

    async reloadInstalledPackages() {
        const installedBefore = this.getInstalledVersions();

        try {
            await this.showProgress(() => this.loadInstalledPackages());
        } catch (error) {
            this.logError(error);
        }

        this.notifyIfInstalledChanged(installedBefore);
    }

    // Reading the board names loads all platforms in arduino-cli, a catalog update changes no installed package
    notifyIfInstalledChanged(installedBefore) {
        const isInstalledChanged = this.getInstalledVersions() !== installedBefore;

        if (isInstalledChanged) {
            this.notifyPackagesChanged();
        }
    }

    getInstalledVersions() {
        const installedVersions = this.getAllPackages().map((pkg) => `${pkg.id}@${pkg.version}`);

        return installedVersions.sort().join();
    }

    async updateCatalog() {
        try {
            await cliLock.runInBackground(this.source.plural, async () => {
                await cli.runCommand(this.source.updateIndexArgs);
                await this.globalStorage.update(this.catalogDateKey, Date.now());
            });
        } catch (error) {
            this.logError(error);
        }

        await this.reloadInstalledPackages();
    }

    logError(error) {
        cli.output.appendLine(`${this.source.plural}: ${error.message}`);
    }

    showGroups(groups) {
        for (const group of groups) {
            group.items.sort(packageItems.compareByUpdateThenName);
        }

        this.groups = groups;

        const basicPackageId = sotSetup.BASIC_PACKAGE_IDS[this.source.key];

        this.showListState({
            updateCount: this.getUpdatablePackages().length,
            hasBasicPackage: Boolean(this.findInstalledPackage(basicPackageId)),
        });
        this.treeChanged.fire();
    }

    // Badge and context keys (package.json, menus) of the shown list
    showListState({ updateCount, hasBasicPackage }) {
        const hasUpdates = updateCount > 0;
        const updateBadge = {
            value: updateCount,
            tooltip: packageItems.formatUpdateCount(updateCount),
        };

        this.treeView.badge = hasUpdates ? updateBadge : undefined;
        vscode.commands.executeCommand('setContext', `arduinoSot.${this.source.key}.hasUpdates`, hasUpdates);
        vscode.commands.executeCommand('setContext', `arduinoSot.${this.source.key}.hasBasicPackage`, hasBasicPackage);
    }
}

module.exports = {
    PackageView,
};
