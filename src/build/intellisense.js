'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { parseCompileEntry } = require('./compileCommand');
const { readJsonFile, readJsonFileOrDefault, writeJsonFile } = require('../common/jsonFile');

const CONFIGURATION_NAME = 'Arduino';


// The C/C++ extension reads c_cpp_properties.json only from the workspace folder
const updateCppProperties = (project) => {
    const compileCommandsFile = path.join(project.buildDir, 'compile_commands.json');
    const compileEntries = readJsonFileOrDefault(compileCommandsFile, []);

    const isEverythingFromBuildCache = compileEntries.length === 0;

    if (isEverythingFromBuildCache) {
        return;
    }

    const compilerSettings = parseCompileEntry(findMainEntry(compileEntries));
    const arduinoHeader = loadArduinoHeader(compilerSettings.includePath);
    const workspaceDir = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(project.dir))?.uri.fsPath ?? project.dir;

    const configuration = {
        name: getConfigurationName(project, workspaceDir),
        compilerPath: compilerSettings.compilerPath,
        compilerArgs: compilerSettings.compilerArgs,
        includePath: [
            project.sketchDir,
            ...compilerSettings.includePath,
        ],
        defines: compilerSettings.defines,
        forcedInclude: arduinoHeader ? [arduinoHeader] : [],
        cStandard: 'c11',
        cppStandard: compilerSettings.cppStandard || 'c++17',
    };

    saveConfiguration(workspaceDir, configuration);
};


const getConfigurationName = (project, workspaceDir) => {
    const sketchPath = path.relative(workspaceDir, project.dir).replaceAll(path.sep, '/');

    return sketchPath ? `${CONFIGURATION_NAME}: ${sketchPath}` : CONFIGURATION_NAME;
};

// The C/C++ extension reads its configuration again on every change of the file, also on an identical rewrite
const saveConfiguration = (workspaceDir, configuration) => {
    const propertiesFile = path.join(workspaceDir, '.vscode', 'c_cpp_properties.json');
    const properties = readProperties(propertiesFile);
    const savedText = JSON.stringify(properties);
    const otherConfigurations = properties.configurations.filter((other) => other.name !== configuration.name);

    properties.configurations = [
        configuration,
        ...otherConfigurations,
    ];

    const isUnchanged = JSON.stringify(properties) === savedText;

    if (isUnchanged) {
        return;
    }

    writeJsonFile(propertiesFile, properties);
};

// A file with comments throws here and stays untouched, rewriting it would drop the comments
const readProperties = (propertiesFile) => {
    if (!fs.existsSync(propertiesFile)) {
        return {
            configurations: [],
            version: 4,
        };
    }

    return readJsonFile(propertiesFile);
};

const findMainEntry = (compileEntries) => {
    const sketchEntry = compileEntries.find((compileEntry) => compileEntry.file.endsWith('.ino.cpp'));

    const [firstEntry] = compileEntries;

    return sketchEntry ?? firstEntry;
};

const loadArduinoHeader = (includePaths) => {
    const candidates = includePaths.map((folder) => path.join(folder, 'Arduino.h'));

    return candidates.find((file) => fs.existsSync(file));
};

module.exports = {
    updateCppProperties,
};
