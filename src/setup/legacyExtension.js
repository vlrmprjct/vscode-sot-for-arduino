'use strict';

const vscode = require('vscode');

const { l10n } = vscode;

const LEGACY_EXTENSION_ID = 'vscode-arduino.vscode-arduino-community';
const WARNED_KEY = 'legacyExtensionWarned';


// The former Arduino extension writes board and port into the first workspace folder, whatever file is open
const warnAboutLegacyExtension = async (globalState) => {
    const isLegacyEnabled = Boolean(vscode.extensions.getExtension(LEGACY_EXTENSION_ID));
    const isWarnedBefore = globalState.get(WARNED_KEY, false);

    if (!isLegacyEnabled || isWarnedBefore) {
        return;
    }

    await globalState.update(WARNED_KEY, true);

    const uninstallButton = l10n.t('Uninstall');
    const answer = await vscode.window.showWarningMessage(
        l10n.t('The Arduino Community extension is enabled as well. It writes board and port of every project into the first workspace folder. Uninstall it?'),
        uninstallButton,
    );

    if (answer === uninstallButton) {
        await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', LEGACY_EXTENSION_ID);
    }
};

module.exports = {
    LEGACY_EXTENSION_ID,
    warnAboutLegacyExtension,
};
