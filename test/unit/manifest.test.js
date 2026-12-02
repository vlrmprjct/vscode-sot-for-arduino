'use strict';

const fs = require('fs');
const path = require('path');
const { EXTENSION_DIR, state, check, src, createContext } = require('../support/toolkit');
const { readExtensionJson } = require('../support/helpers');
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

const structureListsEverySourceFile = () => {
    const contributing = fs.readFileSync(path.join(EXTENSION_DIR, 'contributing.md'), 'utf8');
    const sourceFiles = findSourceFiles(path.join(EXTENSION_DIR, 'src'));
    const relativeFiles = sourceFiles.map((file) => path.relative(EXTENSION_DIR, file).replace(/\\/g, '/'));
    const unlistedFiles = relativeFiles.filter((file) => !contributing.includes(`| \`${file}\` |`));
    const listedFiles = [...contributing.matchAll(/^\| `(?<file>src\/[^`]+)` \|/gm)].map((match) => match.groups.file);
    const missingFiles = listedFiles.filter((file) => !relativeFiles.includes(file));

    check(
        'contributing.md: every file of src/ is in the structure table',
        unlistedFiles.length === 0,
        unlistedFiles.join(', '),
    );
    check(
        'contributing.md: the structure table has no deleted files',
        missingFiles.length === 0,
        missingFiles.join(', '),
    );
};


const everyCommandIsRegistered = () => {
    src('extension.js').activate(createContext());

    const declaredCommands = readExtensionJson('package.json').contributes.commands.map((entry) => entry.command);
    const registeredCommands = [...state.registered.keys()];
    const missingCommands = declaredCommands.filter((name) => !state.registered.has(name));
    const undeclaredCommands = registeredCommands.filter((name) => !declaredCommands.includes(name));

    check('every command of package.json is registered', missingCommands.length === 0, missingCommands.join(', '));
    check(
        'every registered command is declared in package.json',
        undeclaredCommands.length === 0,
        undeclaredCommands.join(', '),
    );
};

const manifestIsConsistent = () => {
    const manifest = readExtensionJson('package.json');
    const knownCommands = new Set(manifest.contributes.commands.map((entry) => entry.command));
    const references = [
        ...Object.values(manifest.contributes.menus).flat(),
        ...manifest.contributes.keybindings,
    ];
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
const projectCommandsNeedArduinoWorkspace = () => {
    const manifest = readExtensionJson('package.json');
    const extensionSource = fs.readFileSync(path.join(EXTENSION_DIR, 'src', 'extension.js'), 'utf8');
    const projectCommands = [...extensionSource.matchAll(/^ {8}(?<name>\w+): withProject\(/gm)];
    const hiddenOutsideWorkspace = new Set(manifest.contributes.menus.commandPalette
        .filter((entry) => entry.when === 'false' || entry.when === 'arduinoSot.isArduinoWorkspace')
        .map((entry) => entry.command));
    const alwaysShown = projectCommands
        .map((match) => `arduinoSot.${match.groups.name}`)
        .filter((command) => !hiddenOutsideWorkspace.has(command));

    check(
        'project commands: in the command palette only in an Arduino workspace',
        projectCommands.length > 0 && alwaysShown.length === 0,
        alwaysShown.join(', ') || projectCommands.length,
    );
};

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
    ['project commands in the command palette', projectCommandsNeedArduinoWorkspace],
    ['translations', everythingIsTranslated],
    ['structure table', structureListsEverySourceFile],
];
