'use strict';

const fs = require('fs');
const path = require('path');

const FLAGS_WITH_SEPARATE_VALUE = {
    '-I': 'addIncludePath',
    '-isystem': 'addIncludePath',
    '-iprefix': 'setIncludePrefix',
    '-iwithprefixbefore': 'addPrefixedIncludePath',
    '-iwithprefix': 'addPrefixedIncludePath',
    '-D': 'addDefine',
};

const FLAGS_WITH_ATTACHED_VALUE = [
    ['-isystem', 'addIncludePath'],
    ['-I', 'addIncludePath'],
    ['-D', 'addDefine'],
    ['-std=', 'setCppStandard'],
    ['-m', 'addMachineFlag'],
];


const parseCompileEntry = (compileEntry) => {
    const commandLine = compileEntry.arguments ?? splitCommandLine(compileEntry.command);
    const [compilerPath, ...args] = expandResponseFiles(commandLine, compileEntry.directory);
    const compilerSettings = new CompilerSettings(compilerPath);
    const remainingArgs = args[Symbol.iterator]();

    for (const arg of remainingArgs) {
        const separateValueMethod = FLAGS_WITH_SEPARATE_VALUE[arg];
        const attachedFlag = FLAGS_WITH_ATTACHED_VALUE.find(([flag]) => arg.startsWith(flag));

        if (separateValueMethod) {
            compilerSettings[separateValueMethod](remainingArgs.next().value);
        } else if (attachedFlag) {
            const [flag, attachedValueMethod] = attachedFlag;

            compilerSettings[attachedValueMethod](arg.slice(flag.length));
        }
    }

    compilerSettings.removeDuplicateIncludePaths();

    return compilerSettings;
};


const splitCommandLine = (commandLine) => {
    const argMatches = commandLine.matchAll(/"(?<quoted>(?:\\.|[^"\\])*)"|(?<plain>\S+)/g);

    return [...argMatches].map((argMatch) => {
        const { quoted, plain } = argMatch.groups;

        if (quoted === undefined) {
            return plain;
        }

        return quoted.replace(/\\"/g, '"');
    });
};

// ESP32 puts includes and flags into response files: "@path/to/flags"
const expandResponseFiles = (args, cwd) => {
    return args.flatMap((arg) => {
        if (!arg.startsWith('@')) {
            return [arg];
        }

        const responseFile = path.resolve(cwd, arg.slice(1));

        if (!fs.existsSync(responseFile)) {
            return [];
        }

        const fileArgs = splitCommandLine(fs.readFileSync(responseFile, 'utf8'));

        return expandResponseFiles(fileArgs, cwd);
    });
};


class CompilerSettings {
    constructor(compilerPath) {
        this.compilerPath = compilerPath;
        this.includePath = [];
        this.defines = [];
        this.compilerArgs = [];
        this.cppStandard = '';
        this.includePrefix = '';
    }

    addIncludePath(value) {
        this.includePath.push(value);
    }

    addPrefixedIncludePath(value) {
        this.includePath.push(this.includePrefix + value);
    }

    setIncludePrefix(value) {
        this.includePrefix = value;
    }

    addDefine(value) {
        this.defines.push(value);
    }

    setCppStandard(value) {
        this.cppStandard = value;
    }

    addMachineFlag(value) {
        this.compilerArgs.push(`-m${value}`);
    }

    removeDuplicateIncludePaths() {
        const normalizedPaths = this.includePath.map((includePath) => path.normalize(includePath));

        this.includePath = [...new Set(normalizedPaths)];
    }
}

module.exports = {
    parseCompileEntry,
};
