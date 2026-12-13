'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject, readExtensionJson, runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');
const { getSourceTexts } = require('../checks/l10n');


const findSourceFiles = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    return entries.flatMap((entry) => {
        const fullPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
            return findSourceFiles(fullPath);
        }

        return entry.name.endsWith('.js') ? [fullPath] : [];
    });
};

const everyCommandIsRegistered = async () => {
    src('extension.js').activate(createContext());

    const declaredCommands = readExtensionJson('package.json').contributes.commands.map((entry) => entry.command);
    const registeredCommands = [...state.registered.keys()];
    const missingCommands = declaredCommands.filter((name) => !state.registered.has(name));
    const undeclaredCommands = registeredCommands.filter((name) => !declaredCommands.includes(name));

    check('every command of package.json is registered', missingCommands.length === 0, missingCommands.join(', '));

    const declaredViews = Object.values(readExtensionJson('package.json').contributes.views).flat();
    const missingViews = declaredViews.map((view) => view.id).filter((viewId) => !state.treeViews[viewId]);

    check('every view of package.json gets its tree', missingViews.length === 0, missingViews.join(', '));
    check(
        'every registered command is declared in package.json',
        undeclaredCommands.length === 0,
        undeclaredCommands.join(', '),
    );

    const menuCommands = [];

    const project = openProject(createProjectDir({ board: 'arduino:avr:uno' }));

    stub(vscode.window, 'showQuickPick', async (items) => {
        menuCommands.push(...items.map((item) => item.command).filter(Boolean));
    });
    await runAsCommand(() => src('views/projectMenu.js').showProjectMenu(project));

    const unknownMenuCommands = menuCommands.filter((name) => !state.registered.has(name));

    const hasOnlyKnownCommands = menuCommands.length > 0 && unknownMenuCommands.length === 0;

    check('project menu: only registered commands', hasOnlyKnownCommands, unknownMenuCommands);
};

const manifestIsConsistent = () => {
    const manifest = readExtensionJson('package.json');
    const knownCommands = new Set(manifest.contributes.commands.map((entry) => entry.command));
    const references = [...Object.values(manifest.contributes.menus).flat(), ...manifest.contributes.keybindings];
    const referencedCommands = references.map((entry) => entry.command);
    const unknownCommands = referencedCommands.filter((name) => !knownCommands.has(name));

    check(
        'menus and keybindings only reference existing commands',
        unknownCommands.length === 0,
        unknownCommands.join(', '),
    );

    const placeholders = JSON.stringify(manifest).match(/%[^%"]+%/g) ?? [];
    const placeholderKeys = placeholders.map((placeholder) => placeholder.slice(1, -1));
    const englishTexts = readExtensionJson('package.nls.json');
    const hasAllKeys = placeholderKeys.every((key) => key in englishTexts);

    check('every %key% of package.json is in package.nls.json', hasAllKeys, `${placeholderKeys.length} keys`);
};

// Without an Arduino folder these commands could only answer with a hint
const everythingIsTranslated = () => {
    const englishKeys = Object.keys(readExtensionJson('package.nls.json'));
    const germanKeys = Object.keys(readExtensionJson('package.nls.de.json'));
    const hasAllEnglishKeys = englishKeys.every((key) => germanKeys.includes(key));
    const hasSameKeys = englishKeys.length === germanKeys.length && hasAllEnglishKeys;

    check('package.nls.de.json has the same keys as package.nls.json', hasSameKeys);

    const germanBundle = readExtensionJson('l10n/bundle.l10n.de.json');
    const sourceTexts = getSourceTexts();
    const untranslatedTexts = sourceTexts.filter((text) => !(text in germanBundle));
    const unusedTexts = Object.keys(germanBundle).filter((text) => !sourceTexts.includes(text));

    check(
        'every text in the code has a German translation',
        untranslatedTexts.length === 0,
        untranslatedTexts.join(' | '),
    );
    check('the German bundle has no unused entries', unusedTexts.length === 0, unusedTexts.join(' | '));

    const getPlaceholders = (text) => {
        return (text.match(/\{\d+\}/g) ?? []).sort().join();
    };

    const brokenTexts = sourceTexts.filter((text) => {
        return text in germanBundle && getPlaceholders(text) !== getPlaceholders(germanBundle[text]);
    });

    check('translations keep the placeholders {0}, {1}', brokenTexts.length === 0, brokenTexts.join(' | '));
};

module.exports = [
    ['activation', everyCommandIsRegistered],
    ['package.json', manifestIsConsistent],
    ['translations', everythingIsTranslated],
];
