'use strict';

const vscode = require('vscode');
const path = require('path');
const { readJsonFile, writeJsonFile } = require('../common/jsonFile');

const { l10n } = vscode;

// Same file and format as the previous Arduino extension, so existing projects keep working
const CONFIG_DIR = '.vscode';
const CONFIG_NAME = 'arduino.json';
const CONFIG_FILE = path.join(CONFIG_DIR, CONFIG_NAME);
const CONFIG_GLOB = `**/${CONFIG_DIR}/${CONFIG_NAME}`;
const TEXT_FIELDS = [
    'sketch',
    'board',
    'configuration',
    'port',
    'programmer',
    'output',
    'prebuild',
    'postbuild',
];


// Windows also reads "/", Linux and macOS read only "/", so a project folder works on every system
const toPortablePath = (relativePath) => {
    return relativePath.split(path.sep).join('/');
};

const isSet = (value) => {
    return value !== undefined && value !== '';
};

// The file is also written by hand, a wrong type would otherwise end in a TypeError far away from the file
const readConfigFile = (file) => {
    const config = readJsonFile(file);
    const isObject = typeof config === 'object' && config !== null && !Array.isArray(config);

    if (!isObject) {
        throw new Error(l10n.t('The file has to contain one object {…}.'));
    }

    const wrongTextField = TEXT_FIELDS.find((field) => isSet(config[field]) && typeof config[field] !== 'string');

    if (wrongTextField) {
        throw new Error(l10n.t('"{0}" has to be a text.', wrongTextField));
    }

    const { buildPreferences = [] } = config;
    const isPair = (entry) => Array.isArray(entry) && entry.length === 2;
    const isPairList = Array.isArray(buildPreferences) && buildPreferences.every(isPair);

    if (!isPairList) {
        throw new Error(l10n.t('"buildPreferences" has to be a list of [name, value] pairs.'));
    }

    return config;
};


class Project {
    constructor(dir) {
        this.dir = dir;
        this.file = path.join(dir, CONFIG_FILE);
        this.config = readConfigFile(this.file);
    }

    get name() {
        return path.basename(this.dir);
    }

    // Another extension or the user may change the file while a selection is open
    update(changedFields) {
        const mergedConfig = {
            ...readJsonFile(this.file),
            ...changedFields,
        };
        const setFields = Object.entries(mergedConfig).filter(([, value]) => isSet(value));

        this.config = Object.fromEntries(setFields);
        writeJsonFile(this.file, this.config);
    }

    setBoard(board, port) {
        const { board: savedBoard, configuration: savedOptions, port: savedPort } = readJsonFile(this.file);
        const isOtherBoard = board !== savedBoard;

        this.update({
            board,
            configuration: isOtherBoard ? undefined : savedOptions,
            port: port ?? savedPort,
        });
    }

    setSketchFile(sketchFile) {
        this.update({ sketch: toPortablePath(path.relative(this.dir, sketchFile)) });
    }

    get fqbn() {
        const { board, configuration } = this.config;

        if (!board) {
            return '';
        }

        const fqbnParts = [
            board,
            configuration,
        ];

        return fqbnParts.filter(Boolean).join(':');
    }

    get sketchFile() {
        if (!this.config.sketch) {
            return '';
        }

        return path.resolve(this.dir, this.config.sketch);
    }

    get sketchDir() {
        return path.dirname(this.sketchFile);
    }

    get buildDir() {
        return path.resolve(this.dir, this.config.output || 'build');
    }

    get buildProperties() {
        const buildPreferences = this.config.buildPreferences ?? [];

        return buildPreferences.flatMap(([key, value]) => [
            '--build-property',
            `${key}=${value}`,
        ]);
    }

    get boardOptions() {
        const configuration = this.config.configuration ?? '';
        const pairTexts = configuration.split(',');
        const pairs = pairTexts.map((pairText) => pairText.split('='));
        const validPairs = pairs.filter(([key, value]) => key && value !== undefined);

        return Object.fromEntries(validPairs);
    }

    saveBoardOptions(boardOptions) {
        const pairs = Object.entries(boardOptions).map(([key, value]) => `${key}=${value}`);

        this.update({ configuration: pairs.join(',') });
    }
}

module.exports = {
    CONFIG_FILE,
    CONFIG_GLOB,
    Project,
    toPortablePath,
};
