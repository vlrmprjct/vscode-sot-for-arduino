'use strict';

const fs = require('fs');
const path = require('path');
const { state, check, src } = require('../support/toolkit');
const { createTempDir, readJsonFile, removeDir, writeJsonFile } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const throwsError = (action) => {
    try {
        action();
        return false;
    } catch {
        return true;
    }
};

const cppPropertiesFromBuild = () => {
    const dir = createTempDir('sot-is-');
    const coreDir = path.join(dir, 'core');
    const flagsFile = path.join(dir, 'flags');

    fs.mkdirSync(coreDir);
    fs.writeFileSync(path.join(coreDir, 'Arduino.h'), '');
    fs.writeFileSync(flagsFile, `-iprefix ${dir}${path.sep} -iwithprefixbefore lib/inc -DFROM_FILE`);

    writeJsonFile(path.join(dir, 'build', 'compile_commands.json'), [
        {
            directory: dir,
            file: path.join(dir, 'build', 'sketch', 'x.ino.cpp'),
            arguments: [
                'g++',
                `-I${coreDir}`,
                '-DF_CPU=16000000L',
                '-std=gnu++17',
                '-mmcu=atmega32u4',
                `@${flagsFile}`,
                'x.cpp',
            ],
        },
    ]);

    const project = {
        dir,
        buildDir: path.join(dir, 'build'),
        sketchDir: path.join(dir, 'sketch'),
    };

    src('build/intellisense.js').updateCppProperties(project);

    const properties = readJsonFile(path.join(dir, '.vscode', 'c_cpp_properties.json'));
    const [configuration] = properties.configurations;

    check('include path from -I', configuration.includePath.includes(coreDir));
    check('include path from @file with -iprefix', configuration.includePath.includes(path.join(dir, 'lib', 'inc')));
    check(
        'defines from arguments and @file',
        configuration.defines.join() === 'F_CPU=16000000L,FROM_FILE',
        configuration.defines.join(),
    );
    check(
        'C++ standard and -m flags',
        configuration.cppStandard === 'gnu++17' && configuration.compilerArgs.join() === '-mmcu=atmega32u4',
    );
    check('Arduino.h is force-included', configuration.forcedInclude[0] === path.join(coreDir, 'Arduino.h'));

    const propertiesFile = path.join(dir, '.vscode', 'c_cpp_properties.json');
    const commentedProperties = `// own settings\n${fs.readFileSync(propertiesFile, 'utf8')}`;

    fs.writeFileSync(propertiesFile, commentedProperties);

    const updateWithComments = () => src('build/intellisense.js').updateCppProperties(project);

    check('file with comments: error instead of overwriting', throwsError(updateWithComments));
    check('file with comments stays unchanged', fs.readFileSync(propertiesFile, 'utf8') === commentedProperties);

    removeDir(dir);
};

const sketchesShareWorkspaceFolder = () => {
    const workspaceDir = createTempDir('sot-is-ws-');
    const sketchNames = [
        'blink',
        'serial',
    ];

    state.workspaceFolders.push({ uri: vscode.Uri.file(workspaceDir) });

    for (const name of sketchNames) {
        const dir = path.join(workspaceDir, name);
        const compileEntry = {
            directory: dir,
            file: path.join(dir, 'build', 'sketch', `${name}.ino.cpp`),
            arguments: [
                'g++',
                `-D${name.toUpperCase()}`,
                'x.cpp',
            ],
        };

        writeJsonFile(path.join(dir, 'build', 'compile_commands.json'), [compileEntry]);
        src('build/intellisense.js').updateCppProperties({
            dir,
            buildDir: path.join(dir, 'build'),
            sketchDir: dir,
        });
    }

    const properties = readJsonFile(path.join(workspaceDir, '.vscode', 'c_cpp_properties.json'));
    const entries = properties.configurations.map(({ name, defines }) => `${name}=${defines.join()}`).sort();

    check(
        'two sketches in one workspace folder: one entry each, named after the subfolder',
        entries.join(' | ') === 'Arduino: blink=BLINK | Arduino: serial=SERIAL',
        entries.join(' | '),
    );

    removeDir(workspaceDir);
};

module.exports = [
    ['IntelliSense', cppPropertiesFromBuild],
    ['IntelliSense for several sketches in one folder', sketchesShareWorkspaceFolder],
];
