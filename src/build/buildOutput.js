'use strict';

const { getSetting } = require('../common/settings');

const VERBOSE_NOISE = {
    quotedProgramCall: /^"/,
    programCall: /^(?:[A-Za-z]:[\\/]|\/)\S*\s-/,
    fileFromBuildCache: /^Using previously compiled file: /,
    cachedDependencies: /^Using cached /,
    librarySearch: /^(?:Alternatives for |ResolveLibrary\(|\s+-> candidates: )/,
};


const getOutputMode = () => {
    const modeName = getSetting('buildOutput');
    const outputModes = createOutputModes();

    return outputModes[modeName] ?? outputModes.normal;
};

const isVerboseNoise = (line) => {
    return Object.values(VERBOSE_NOISE).some((pattern) => pattern.test(line));
};


const createOutputModes = () => {
    return {
        normal: {
            args: [],
            showLine: undefined,
        },
        detailed: {
            args: ['--verbose'],
            showLine: isUsefulLine,
        },
        verbose: {
            args: ['--verbose'],
            showLine: undefined,
        },
    };
};

const isUsefulLine = (line) => {
    return !isVerboseNoise(line);
};

module.exports = {
    getOutputMode,
    isVerboseNoise,
};
