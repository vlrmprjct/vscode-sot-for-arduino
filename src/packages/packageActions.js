'use strict';

const vscode = require('vscode');
const cli = require('../cli/cli');
const { runInstallation } = require('../cli/installation');
const { confirmOrCancel, requireSuccess } = require('../common/commandFlow');
const { showQuickPickOrCancel } = require('../common/quickPick');

const { l10n } = vscode;

const MAX_LISTED_UPDATES = 15;


const installPackage = (view, pkg) => {
    return runPackageAction(view, pkg, {
        args: view.source.getInstallArgs(pkg, pkg.latest),
        title: l10n.t('Install {0}', pkg.label),
        busyText: l10n.t('installing …'),
    });
};

const updatePackage = (view, pkg) => {
    return runPackageAction(view, pkg, createUpdateAction(view, pkg));
};

const createUpdateAction = (view, pkg) => {
    return {
        args: view.source.getInstallArgs(pkg, pkg.update),
        title: l10n.t('Update {0}', pkg.label),
        busyText: l10n.t('updating …'),
        onSuccess: () => view.rememberUpdate(pkg),
    };
};

const removePackage = async (view, pkg) => {
    await confirmOrCancel(l10n.t('Remove {0}?', pkg.label), undefined, l10n.t('Remove'));

    await runPackageAction(view, pkg, {
        args: view.source.getUninstallArgs(pkg),
        title: l10n.t('Remove {0}', pkg.label),
        busyText: l10n.t('removing …'),
    });

    view.source.cleanUpAfterUninstall?.(pkg);
};

const selectPackageVersion = async (view, pkg) => {
    const versions = await loadAvailableVersions(view, pkg);

    if (versions.length === 0) {
        vscode.window.showInformationMessage(l10n.t('{0} is not in the catalog (installed manually).', pkg.label));
        return;
    }

    const installedVersion = view.findInstalledPackage(pkg.id)?.version;

    const newestFirst = [...versions].reverse();
    const versionItems = newestFirst.map((version) => {
        return {
            label: version,
            description: version === installedVersion ? l10n.t('installed') : '',
        };
    });

    const choice = await showQuickPickOrCancel(versionItems, l10n.t('{0}: Version', pkg.label));
    const { label: version } = choice;

    await runPackageAction(view, pkg, {
        args: view.source.getInstallArgs(pkg, version),
        title: `${pkg.label} ${version}`,
        busyText: l10n.t('installing {0} …', version),
    });
};

// From the command palette the list may not have been loaded yet
const updateAllPackages = async (view) => {
    if (!view.groups) {
        await view.loadPackages();
    }

    const updatablePackages = view.getUpdatablePackages();

    if (updatablePackages.length === 0) {
        vscode.window.showInformationMessage(l10n.t('Everything is up to date.'));
        return;
    }

    const packageNoun = updatablePackages.length === 1 ? view.source.noun : view.source.plural;

    await confirmOrCancel(
        l10n.t('Update {0} {1}?', updatablePackages.length, packageNoun),
        formatUpdateList(updatablePackages),
        l10n.t('Update'),
    );

    try {
        for (const pkg of updatablePackages) {
            await runPackageCli(view, pkg, createUpdateAction(view, pkg));
            view.setBusy(pkg, l10n.t('updated to {0}', pkg.update));
        }
    } finally {
        await view.reloadInstalledPackages();
        updatablePackages.forEach((pkg) => view.clearBusy(pkg));
    }
};


const runPackageAction = async (view, pkg, action) => {
    try {
        await runPackageCli(view, pkg, action);
    } finally {
        await view.reloadInstalledPackages();
        view.clearBusy(pkg);
    }
};

// Reading the installed packages loads all platforms in arduino-cli, "update all" reads them once at the end
const runPackageCli = async (view, pkg, { args, title, busyText, onSuccess = () => { } }) => {
    const runCli = () => {
        return view.showProgress(() => cli.runWithProgress(args, { title }));
    };

    view.setBusy(pkg, busyText);

    const isSuccessful = await runInstallation(title, runCli);

    requireSuccess(isSuccessful, title);
    onSuccess();
};

const loadAvailableVersions = async (view, pkg) => {
    if (pkg.versions) {
        return pkg.versions;
    }

    const searchHits = await view.source.searchPackages(pkg.id);
    const catalogEntry = searchHits.find((searchHit) => searchHit.id === pkg.id);

    return catalogEntry?.versions ?? [];
};

const formatUpdateList = (updatablePackages) => {
    const lines = updatablePackages.map((pkg) => `${pkg.label} ${pkg.version} → ${pkg.update}`);

    if (lines.length <= MAX_LISTED_UPDATES) {
        return lines.join('\n');
    }

    const hiddenCount = lines.length - MAX_LISTED_UPDATES;
    const shownLines = [
        ...lines.slice(0, MAX_LISTED_UPDATES),
        l10n.t('… and {0} more', hiddenCount),
    ];

    return shownLines.join('\n');
};

module.exports = {
    installPackage,
    updatePackage,
    removePackage,
    selectPackageVersion,
    updateAllPackages,
};
