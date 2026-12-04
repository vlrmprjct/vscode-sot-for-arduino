'use strict';

const { l10n } = require('vscode');

// arduino-cli translates the size lines, with English output the patterns always match
const ENGLISH_OUTPUT_ENV = { ARDUINO_LOCALE: 'en' };

const MEMORY_TYPES = {
    flash: {
        name: 'Flash',
        icon: 'file-binary',
    },
    ram: {
        name: 'RAM',
        icon: 'chip',
    },
};

const SIZE_LINE_PATTERNS = {
    flash: /Sketch uses (?<used>\d+) bytes \((?<percent>\d+)%\) of program storage space\. Maximum is (?<max>\d+) bytes/,
    ram: /Global variables use (?<used>\d+) bytes \((?<percent>\d+)%\) of dynamic memory.*Maximum is (?<max>\d+) bytes/,
};

const WARNING_PERCENT = 90;
const STORAGE_KEY = 'cache.usage';

let usageByProjectDir = new Map();
let globalStorage = null;


const loadSavedUsage = (globalState) => {
    globalStorage = globalState;

    const savedUsage = globalStorage.get(STORAGE_KEY) ?? {};

    usageByProjectDir = new Map(Object.entries(savedUsage));
};

const saveUsageFromOutput = (project, compilerOutput) => {
    const lastUsage = parseUsage(compilerOutput);
    const isFailedBuild = Object.keys(lastUsage).length === 0;

    if (isFailedBuild) {
        return;
    }

    usageByProjectDir.set(project.dir, lastUsage);
    globalStorage?.update(STORAGE_KEY, Object.fromEntries(usageByProjectDir));
};

const getUsage = (project) => {
    return usageByProjectDir.get(project.dir) ?? {};
};

const isCritical = (typeUsage) => {
    return typeUsage.percent >= WARNING_PERCENT;
};

const formatBytes = (memoryType, typeUsage) => {
    const memoryName = MEMORY_TYPES[memoryType].name;

    return l10n.t('{0}: {1} of {2} bytes', memoryName, typeUsage.used, typeUsage.max);
};

const formatByteLines = (lastUsage) => {
    return Object.entries(lastUsage).map(([memoryType, typeUsage]) => formatBytes(memoryType, typeUsage));
};

const parseUsage = (compilerOutput) => {
    const lastUsage = {};

    for (const [memoryType, pattern] of Object.entries(SIZE_LINE_PATTERNS)) {
        const match = compilerOutput.match(pattern);

        if (match) {
            lastUsage[memoryType] = {
                used: Number(match.groups.used),
                percent: Number(match.groups.percent),
                max: Number(match.groups.max),
            };
        }
    }

    return lastUsage;
};

module.exports = {
    ENGLISH_OUTPUT_ENV,
    MEMORY_TYPES,
    loadSavedUsage,
    saveUsageFromOutput,
    getUsage,
    isCritical,
    formatBytes,
    formatByteLines,
    parseUsage,
};
