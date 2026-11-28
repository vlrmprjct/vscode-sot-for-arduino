'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, removeDir } = require('../support/helpers');

const WINDOWS_IDE1_NAMES = [
    'Arduino IDE 1.8',
    'Arduino IDE 1.8 (Microsoft Store)',
];


const writeFile = (file, content = '') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
};

const writeIde2Settings = (homeDir, dataDir, sketchbookDir) => {
    const settingsLines = [
        'directories:',
        '    builtin:',
        `        libraries: ${path.join(dataDir, 'libraries')}`,
        `    data: ${dataDir}`,
        `    user: ${sketchbookDir}`,
    ];

    writeFile(path.join(homeDir, '.arduinoIDE', 'arduino-cli.yaml'), settingsLines.join('\n'));
};

const getWindowsLocations = (homeDir) => {
    return src('ide/arduinoIde.js').getIdeLocations('win32', homeDir, path.join(homeDir, 'AppData', 'Local'));
};

const formatIdes = (ides) => {
    return ides.map(({ name, dataDir, sketchbookDir }) => `${name}: ${dataDir} | ${sketchbookDir}`).join(' ; ');
};


const ideLocations = () => {
    const { getIdeLocations } = src('ide/arduinoIde.js');
    const home = path.join(path.sep, 'home', 'user');

    const linux = getIdeLocations('linux', home);
    const macos = getIdeLocations('darwin', home);
    const windows = getWindowsLocations(home);
    const windowsDataDirs = windows.ide1Installations.map(({ dataDir }) => dataDir);
    const expectedWindowsDataDirs = [
        path.join(home, 'AppData', 'Local', 'Arduino15'),
        path.join(home, 'Documents', 'ArduinoData'),
    ];

    check(
        'Linux: ~/.arduino15 and ~/Arduino',
        linux.dataDir === path.join(home, '.arduino15') && linux.sketchbookDir === path.join(home, 'Arduino'),
    );
    check('macOS: ~/Library/Arduino15', macos.dataDir === path.join(home, 'Library', 'Arduino15'));
    check(
        'Windows: IDE 1.8 in AppData\\Local\\Arduino15, the Store version in Documents\\ArduinoData',
        windowsDataDirs.join() === expectedWindowsDataDirs.join(),
        windowsDataDirs.join(),
    );
    check(
        'Windows: both versions of IDE 1.8 are named apart',
        windows.ide1Installations.map(({ name }) => name).join() === WINDOWS_IDE1_NAMES.join(),
    );
};

const findInstalledIdes = () => {
    const { loadArduinoIdes } = src('ide/arduinoIde.js');
    const homeDir = createTempDir('sot-ide-');
    const locations = getWindowsLocations(homeDir);
    const [classicIde, storeIde] = locations.ide1Installations;

    check('nothing installed: no IDE', loadArduinoIdes(locations).length === 0);

    const ide1SketchbookDir = path.join(homeDir, 'OneDrive', 'Arduino');

    writeFile(path.join(classicIde.dataDir, 'preferences.txt'), `ide.accessible=false\nsketchbook.path=${ide1SketchbookDir}\n`);
    writeFile(path.join(storeIde.dataDir, 'preferences.txt'));

    check(
        'IDE 1.8 and its Store version: sketchbook.path of preferences.txt, otherwise Documents\\Arduino',
        formatIdes(loadArduinoIdes(locations)) === [
            `Arduino IDE 1.8: ${classicIde.dataDir} | ${ide1SketchbookDir}`,
            `Arduino IDE 1.8 (Microsoft Store): ${storeIde.dataDir} | ${locations.sketchbookDir}`,
        ].join(' ; '),
        formatIdes(loadArduinoIdes(locations)),
    );

    const ide2DataDir = path.join(homeDir, 'ide2data');
    const ide2SketchbookDir = path.join(homeDir, 'Projects', 'Arduino');

    writeIde2Settings(homeDir, ide2DataDir, ide2SketchbookDir);

    const [firstIde] = loadArduinoIdes(locations);

    check(
        'IDE 2: folders from its settings, listed first',
        formatIdes([firstIde]) === `Arduino IDE 2: ${ide2DataDir} | ${ide2SketchbookDir}`,
        formatIdes(loadArduinoIdes(locations)),
    );

    writeIde2Settings(homeDir, classicIde.dataDir, ide2SketchbookDir);

    const ideNames = loadArduinoIdes(locations).map(({ name }) => name).join();

    check(
        'IDE 2 in the folder of an older IDE 1.8: only IDE 2 counts there',
        ideNames === 'Arduino IDE 2,Arduino IDE 1.8 (Microsoft Store)',
        ideNames,
    );

    removeDir(homeDir);
};

const menusFollowTheIdes = () => {
    const homeDir = createTempDir('sot-ide-menu-');
    const arduinoIde = src('ide/arduinoIde.js');
    const ide2DataDir = path.join(homeDir, 'AppData', 'Local', 'Arduino15');

    state.root = path.join(homeDir, 'ArduinoSoT');
    stub(os, 'homedir', () => homeDir);
    stub(process.env, 'LOCALAPPDATA', path.join(homeDir, 'AppData', 'Local'));

    const showMenus = () => {
        arduinoIde.updateIdeMenus();

        const { contextKeys } = state;

        return `import ${contextKeys['arduinoSot.canImportFromArduinoIde']}, link ${contextKeys['arduinoSot.canLinkArduinoIde']}`;
    };

    check('no IDE: neither import nor link', showMenus() === 'import false, link false', showMenus());

    writeIde2Settings(homeDir, ide2DataDir, path.join(homeDir, 'Documents', 'Arduino'));

    check('IDE 2 with its own folders: import and link', showMenus() === 'import true, link true', showMenus());

    const sotDataDir = path.join(state.root, 'boards');
    const sotDataDirAsTyped = process.platform === 'win32' ? sotDataDir.toUpperCase() : sotDataDir;

    writeIde2Settings(homeDir, sotDataDirAsTyped, state.root);

    const linkedMenus = showMenus();

    check('IDE 2 on the SoT folder: no import, no link', linkedMenus === 'import false, link false', linkedMenus);

    removeDir(homeDir);
};

module.exports = [
    ['IDE locations per system', ideLocations],
    ['find the installed Arduino IDEs', findInstalledIdes],
    ['import and link only with an IDE to use', menusFollowTheIdes],
];
