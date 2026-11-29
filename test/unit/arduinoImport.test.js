'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, removeDir, runAsCommand } = require('../support/helpers');


const writeFile = (file, content = '') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
};

const PLATFORM_FILE = path.join('packages', 'arduino', 'hardware', 'avr', 'platform.txt');

const createIdeDataDir = (dataDir) => {
    writeFile(path.join(dataDir, PLATFORM_FILE));
};

const createSketchbook = (sketchbookDir) => {
    writeFile(path.join(sketchbookDir, 'libraries', 'Bounce2', 'library.properties'));
};

const copyFolders = async () => {
    const { copyFolder } = src('ide/arduinoImport.js');
    const { isBoardsContent } = src('ide/importFilter.js');
    const sourceDir = createTempDir('sot-ide-data-');
    const targetDir = createTempDir('sot-boards-');
    const sharedFile = path.join('packages', 'arduino', 'tools', 'avrdude.conf');

    writeFile(path.join(sourceDir, sharedFile), 'from the IDE');
    writeFile(path.join(sourceDir, 'packages', 'arduino', 'hardware', 'avr', 'platform.txt'), 'new');
    writeFile(path.join(sourceDir, 'staging', 'packages', 'big.zip'));
    writeFile(path.join(sourceDir, 'cache', 'index.json'));
    writeFile(path.join(sourceDir, 'arduino-cli.yaml'));
    writeFile(path.join(targetDir, sharedFile), 'in the SoT folder');

    await copyFolder(sourceDir, targetDir, isBoardsContent);

    const keptContent = fs.readFileSync(path.join(targetDir, sharedFile), 'utf8');
    const hasNewFile = fs.existsSync(path.join(targetDir, 'packages', 'arduino', 'hardware', 'avr', 'platform.txt'));
    const leftOut = [
        'staging',
        'cache',
        'arduino-cli.yaml',
    ].filter((name) => fs.existsSync(path.join(targetDir, name)));

    check('new files are copied', hasNewFile);
    check('existing files in the SoT folder are not overwritten', keptContent === 'in the SoT folder', keptContent);
    check('work folders and arduino-cli.yaml of the IDE stay out', leftOut.length === 0, leftOut.join());

    removeDir(sourceDir);
    removeDir(targetDir);
};

const skipInstalledBoardPackages = async () => {
    const { copyFolder } = src('ide/arduinoImport.js');
    const { createBoardsFilter } = src('ide/importFilter.js');
    const sourceDir = createTempDir('sot-ide-data-');
    const targetDir = createTempDir('sot-boards-');
    const attinyDir = path.join('packages', 'ATTinyCore', 'hardware', 'avr');
    const newTool = path.join('packages', 'ATTinyCore', 'tools', 'micronucleus', '2.0', 'micronucleus.exe');

    writeFile(path.join(targetDir, attinyDir, '1.5.2', 'platform.txt'));
    writeFile(path.join(sourceDir, attinyDir, '1.5.1', 'platform.txt'));
    writeFile(path.join(sourceDir, PLATFORM_FILE));
    writeFile(path.join(sourceDir, newTool));

    await copyFolder(sourceDir, targetDir, createBoardsFilter(targetDir));

    const attinyVersions = fs.readdirSync(path.join(targetDir, attinyDir)).join();

    check('installed board package: no second version', attinyVersions === '1.5.2', attinyVersions);
    check('board package not yet installed: copied', fs.existsSync(path.join(targetDir, PLATFORM_FILE)));
    check('tools: copied, several versions side by side are normal', fs.existsSync(path.join(targetDir, newTool)));
};

const skipInstalledLibraries = async () => {
    const { copyFolder } = src('ide/arduinoImport.js');
    const { createLibrariesFilter } = src('ide/importFilter.js');
    const sourceDir = createTempDir('sot-ide-libraries-');
    const targetDir = createTempDir('sot-libraries-');

    writeFile(path.join(targetDir, 'Bounce2', 'library.properties'), 'version=2.71');
    writeFile(path.join(sourceDir, 'Bounce2', 'library.properties'), 'version=2.70');
    writeFile(path.join(sourceDir, 'Bounce2', 'src', 'Old.h'));
    writeFile(path.join(sourceDir, 'Servo', 'library.properties'));

    await copyFolder(sourceDir, targetDir, createLibrariesFilter(targetDir));

    const isMixed = fs.existsSync(path.join(targetDir, 'Bounce2', 'src', 'Old.h'));

    check('installed library: no files of the other version mixed in', !isMixed);
    check('library not yet installed: copied', fs.existsSync(path.join(targetDir, 'Servo', 'library.properties')));
};

// Creating symlinks needs special rights on Windows, there the check is skipped
const relativeSymlinks = async () => {
    const { copyFolder } = src('ide/arduinoImport.js');
    const sourceDir = createTempDir('sot-ide-links-');
    const targetDir = createTempDir('sot-boards-links-');
    const binDir = path.join(sourceDir, 'packages', 'arduino', 'tools', 'bin');

    writeFile(path.join(binDir, 'avr-gcc-7.3.0'), 'compiler');

    try {
        fs.symlinkSync('avr-gcc-7.3.0', path.join(binDir, 'avr-gcc'));
    } catch {
        check('relative symlinks stay relative (skipped: no symlinks on this system)', true);
        removeDir(sourceDir);
        removeDir(targetDir);
        return;
    }

    await copyFolder(sourceDir, targetDir, () => true);

    const linkTarget = fs.readlinkSync(path.join(targetDir, 'packages', 'arduino', 'tools', 'bin', 'avr-gcc'));

    check('relative symlinks stay relative', linkTarget === 'avr-gcc-7.3.0', linkTarget);

    removeDir(sourceDir);
    removeDir(targetDir);
};

const importOnlyLibraries = async () => {
    const homeDir = createTempDir('sot-ide-home-');
    const sotDir = createTempDir('sot-root-');
    const ideDataDir = path.join(homeDir, 'ide2data');
    const sketchbookDir = path.join(homeDir, 'Projects', 'Arduino');
    const ide2Settings = [
        'directories:',
        `    data: ${ideDataDir}`,
        `    user: ${sketchbookDir}`,
    ];
    const importedViews = [];

    createIdeDataDir(ideDataDir);
    createSketchbook(sketchbookDir);
    writeFile(path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml'), ide2Settings.join('\n'));

    state.root = sotDir;
    stub(os, 'homedir', () => homeDir);

    src('ide/arduinoImport.js').onDidImport((viewKey) => {
        importedViews.push(viewKey);
    });

    await runAsCommand(() => src('ide/arduinoImport.js').importLibraries());

    const hasLibrary = fs.existsSync(path.join(sotDir, 'libraries', 'Bounce2', 'library.properties'));
    const hasBoardPackages = fs.existsSync(path.join(sotDir, 'boards', 'packages'));

    check('libraries copied into the SoT folder', hasLibrary, state.said.join(' | '));
    check('board packages left alone', !hasBoardPackages);
    const reloadedViews = importedViews.join();

    check('only the libraries view reads its packages again', reloadedViews === 'lib', reloadedViews);

    removeDir(homeDir);
    removeDir(sotDir);
};

const userPicksTheIde = async () => {
    const homeDir = createTempDir('sot-ide-two-');
    const sotDir = path.join(homeDir, 'ArduinoSoT');
    const ide1DataDir = path.join(homeDir, 'AppData', 'Local', 'Arduino15');
    const ide2DataDir = path.join(homeDir, 'ide2data');
    const ide2Settings = [
        'directories:',
        `    data: ${ide2DataDir}`,
    ];
    const boardFile = path.join('packages', 'arduino', 'hardware', 'avr', 'platform.txt');

    writeFile(path.join(ide1DataDir, 'preferences.txt'));
    writeFile(path.join(ide1DataDir, boardFile), 'from IDE 1.8');
    writeFile(path.join(ide2DataDir, boardFile), 'from IDE 2');
    writeFile(path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml'), ide2Settings.join('\n'));

    state.root = sotDir;
    state.answers.push('Arduino IDE 1.8');
    stub(os, 'homedir', () => homeDir);
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));

    await runAsCommand(() => src('ide/arduinoImport.js').importBoardPackages());

    const importedFile = path.join(sotDir, 'boards', boardFile);
    const importedText = fs.existsSync(importedFile) ? fs.readFileSync(importedFile, 'utf8') : '';

    check('two IDEs: the board packages of the chosen one are imported', importedText === 'from IDE 1.8', importedText);

    removeDir(homeDir);
};

const chooseMissingFolder = async () => {
    const homeDir = createTempDir('sot-ide-none-');
    const wrongDir = createTempDir('sot-not-ide-');

    state.root = path.join(homeDir, 'ArduinoSoT');
    stub(os, 'homedir', () => homeDir);
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));

    state.answers.push(undefined);
    await runAsCommand(() => src('ide/arduinoImport.js').importBoardPackages());

    check('no IDE, dialog closed: ends without a message', state.said.length === 1, state.said.join(' | '));

    state.said.length = 0;
    state.answers.push('Choose Folder …', wrongDir);
    await runAsCommand(() => src('ide/arduinoImport.js').importBoardPackages());

    const isHintShown = state.said.some((message) => message.startsWith('ERROR') && message.includes('packages'));

    check('folder without board packages: error says what is expected', isHintShown, state.said.join(' | '));
};

const switchIdeToSotFolder = async (importAnswer) => {
    const homeDir = createTempDir('sot-ide-switch-');
    const sotDir = path.join(homeDir, 'ArduinoSoT');
    const ideDataDir = path.join(homeDir, 'ide2data');
    const sketchbookDir = path.join(homeDir, 'Arduino');
    const ide2Settings = [
        'directories:',
        `    data: ${ideDataDir}`,
        `    user: ${sketchbookDir}`,
    ];
    const settingCalls = [];

    createIdeDataDir(ideDataDir);
    createSketchbook(sketchbookDir);
    writeFile(path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml'), ide2Settings.join('\n'));
    writeFile(path.join(sotDir, 'arduino-cli.yaml'));

    state.root = sotDir;
    state.answers.push('Use SoT Folder', importAnswer);
    stub(os, 'homedir', () => homeDir);
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));
    stub(childProcess, 'execFile', (file, args, options, callback) => {
        settingCalls.push(args);
        callback(null, '', '');
    });

    await runAsCommand(() => src('ide/arduinoIdeLink.js').linkArduinoIde());

    const hasBoards = fs.existsSync(path.join(sotDir, 'boards', PLATFORM_FILE));
    const hasLibrary = fs.existsSync(path.join(sotDir, 'libraries', 'Bounce2', 'library.properties'));

    return `boards ${hasBoards}, libraries ${hasLibrary}, switched ${settingCalls.length > 0}`;
};

const switchImportsFirst = async () => {
    const result = await switchIdeToSotFolder('Import First');

    check(
        'switch, import first: packages and libraries copied, then switched',
        result === 'boards true, libraries true, switched true',
        result,
    );
};

const switchWithoutImport = async () => {
    const result = await switchIdeToSotFolder('Skip Import');

    check(
        'switch without import: nothing copied, switched',
        result === 'boards false, libraries false, switched true',
        result,
    );
};

const switchCancelledAtImportQuestion = async () => {
    const result = await switchIdeToSotFolder(undefined);

    check(
        'import question closed: nothing copied, not switched',
        result === 'boards false, libraries false, switched false',
        result,
    );
};

module.exports = [
    ['switch the IDE: import first', switchImportsFirst],
    ['switch the IDE: skip the import', switchWithoutImport],
    ['switch the IDE: close the import question', switchCancelledAtImportQuestion],
    ['import only libraries', importOnlyLibraries],
    ['choose the folder when no IDE is found', chooseMissingFolder],
    ['import from the IDE the user picks', userPicksTheIde],
    ['copy without overwriting', copyFolders],
    ['installed board packages are skipped', skipInstalledBoardPackages],
    ['installed libraries are skipped', skipInstalledLibraries],
    ['symlinks of toolchains', relativeSymlinks],
];
