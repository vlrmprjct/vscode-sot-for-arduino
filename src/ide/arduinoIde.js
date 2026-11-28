'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cli = require('../cli/cli');
const { parseIndentedYamlValue } = require('../common/yamlText');

const IDE2_SETTINGS_FILE = path.join('.arduinoIDE', 'arduino-cli.yaml');
const IDE1_SETTINGS_FILE = 'preferences.txt';
const CAN_IMPORT_KEY = 'arduinoSot.canImportFromArduinoIde';
const CAN_LINK_KEY = 'arduinoSot.canLinkArduinoIde';


// Every kind of Arduino IDE keeps its folders somewhere else: IDE 2 names them in its own settings file,
// IDE 1.8 keeps preferences.txt in its data folder, the Microsoft Store version of 1.8 in Documents\ArduinoData.
// IDE 2 takes over the data folder of an older IDE 1.8, there only IDE 2 counts.
const loadArduinoIdes = (locations = getIdeLocations()) => {
    const ide2 = loadIde2(locations);
    const ide1Installations = locations.ide1Installations.filter(({ dataDir }) => dataDir !== ide2?.dataDir);
    const ide1Candidates = ide1Installations.map((installation) => loadIde1(installation, locations));
    const ides = [
        ide2,
        ...ide1Candidates,
    ];

    return ides.filter(Boolean);
};

const getIdeLocations = (
    platform = process.platform,
    homeDir = os.homedir(),
    localAppData = process.env.LOCALAPPDATA,
) => {
    const documentsDir = path.join(homeDir, 'Documents');
    const windowsDataDir = path.join(localAppData ?? path.join(homeDir, 'AppData', 'Local'), 'Arduino15');
    const locationsByPlatform = {
        win32: {
            dataDir: windowsDataDir,
            sketchbookDir: path.join(documentsDir, 'Arduino'),
            ide1Installations: [
                createIde1Installation('Arduino IDE 1.8', windowsDataDir),
                createIde1Installation('Arduino IDE 1.8 (Microsoft Store)', path.join(documentsDir, 'ArduinoData')),
            ],
        },
        darwin: {
            dataDir: path.join(homeDir, 'Library', 'Arduino15'),
            sketchbookDir: path.join(documentsDir, 'Arduino'),
        },
        linux: {
            dataDir: path.join(homeDir, '.arduino15'),
            sketchbookDir: path.join(homeDir, 'Arduino'),
        },
    };
    const locations = locationsByPlatform[platform] ?? locationsByPlatform.linux;
    const onlyIde1Installation = [createIde1Installation('Arduino IDE 1.8', locations.dataDir)];

    return {
        ...locations,
        homeDir,
        ide1Installations: locations.ide1Installations ?? onlyIde1Installation,
    };
};

const isUsingSotFolder = (ide) => {
    return toComparablePath(ide.dataDir) === toComparablePath(cli.getDirs().data);
};

// Windows ignores the case of paths, "c:\Users" and "C:\users" are the same folder
const toComparablePath = (dir) => {
    const resolvedDir = path.resolve(dir);

    return process.platform === 'win32' ? resolvedDir.toLowerCase() : resolvedDir;
};

const updateIdeMenus = () => {
    const ides = loadArduinoIdes();
    const ide2 = ides.find((ide) => ide.settingsFile);

    vscode.commands.executeCommand('setContext', CAN_IMPORT_KEY, ides.some((ide) => !isUsingSotFolder(ide)));
    vscode.commands.executeCommand('setContext', CAN_LINK_KEY, Boolean(ide2) && !isUsingSotFolder(ide2));
};


const createIde1Installation = (name, dataDir) => {
    return {
        name,
        dataDir,
    };
};

const loadIde2 = ({ homeDir, dataDir, sketchbookDir }) => {
    const settingsFile = path.join(homeDir, IDE2_SETTINGS_FILE);

    if (!fs.existsSync(settingsFile)) {
        return null;
    }

    const settings = fs.readFileSync(settingsFile, 'utf8');

    return {
        name: 'Arduino IDE 2',
        settingsFile,
        dataDir: parseIndentedYamlValue(settings, 'data') || dataDir,
        sketchbookDir: parseIndentedYamlValue(settings, 'user') || sketchbookDir,
    };
};

const loadIde1 = (installation, locations) => {
    const { name, dataDir } = installation;
    const preferencesFile = path.join(dataDir, IDE1_SETTINGS_FILE);

    if (!fs.existsSync(preferencesFile)) {
        return null;
    }

    const preferences = fs.readFileSync(preferencesFile, 'utf8');
    const sketchbookMatch = preferences.match(/^sketchbook\.path=(?<path>.+?)\s*$/m);

    return {
        name,
        dataDir,
        sketchbookDir: sketchbookMatch?.groups.path ?? locations.sketchbookDir,
    };
};

module.exports = {
    loadArduinoIdes,
    getIdeLocations,
    isUsingSotFolder,
    updateIdeMenus,
};
