'use strict';

const os = require('os');
const path = require('path');
const { state, stub, check, src, restartExtension, createContext } = require('../support/toolkit');
const {
    AVR_SIZE_OUTPUT,
    createProjectDir,
    openProject,
    createGccOutput,
    runAsCommand,
} = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const problemsView = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:leonardo' });
    const libraryDir = path.join(os.tmpdir(), 'libraries');
    const sketchFile = path.join(dir, 'code', 'code.ino');
    const headerFile = path.join(libraryDir, 'EEPROM', 'src', 'EEPROM.h');

    const diagnosticsByFile = src('build/problems.js').parseProblems(createGccOutput(dir, libraryDir), dir);

    const formatDiagnostic = (diagnostic) => {
        return `${diagnostic.severity}@${diagnostic.range.startLine}:${diagnostic.range.startColumn}`;
    };

    const sketchDiagnostics = (diagnosticsByFile.get(sketchFile) ?? []).map(formatDiagnostic).join();
    const [helperDiagnostic] = diagnosticsByFile.get(path.join(dir, 'code', 'helper.cpp'));
    const { message: helperMessage } = helperDiagnostic;

    check(
        'files: sketch, helper.cpp, library header (slashes normalized)',
        diagnosticsByFile.size === 3 && diagnosticsByFile.has(headerFile),
        [...diagnosticsByFile.keys()].join(' | '),
    );
    check(
        'severity and 0-based position, duplicate once, linker error without column',
        sketchDiagnostics === '0@4:2,1@3:6,0@8:2,2@8:2,0@6:0',
        sketchDiagnostics,
    );
    check('message without the file prefix', helperMessage === "'x' was not declared in this scope");

    const otherSketch = path.join(os.tmpdir(), 'other-project', 'other.ino');
    const cancelledOutput = 'Compiling sketch...\n';
    const compilerOutputs = [
        createGccOutput(dir, libraryDir),
        cancelledOutput,
        '',
    ];
    const otherProjectOutput = [`${otherSketch}:1:1: error: other`, `${headerFile}:1:1: error: other project`];

    src('build/problems.js').reportProblems({ dir: path.dirname(otherSketch) }, otherProjectOutput.join('\n'));

    stub(src('cli/cli.js'), 'runWithProgress', async (args, options) => {
        const compilerOutput = compilerOutputs.shift();

        options.onOutput(compilerOutput);

        if (compilerOutput === cancelledOutput) {
            throw new vscode.CancellationError();
        }

        return compilerOutput === '';
    });

    const buildProject = () => {
        return runAsCommand(() => src('build/build.js').build(openProject(dir)));
    };

    await buildProject();

    check('failed build: problems shown', state.problems.get(sketchFile)?.length === 5);

    await buildProject();

    check('cancelled build: problems of the last build stay', state.problems.get(sketchFile)?.length === 5);

    await buildProject();

    check('next build without errors clears them', !state.problems.has(sketchFile));
    check('problems of another project stay', state.problems.has(otherSketch));
    check('library file of both projects: problem of the other stays', state.problems.get(headerFile)?.length === 1);
};

const memoryUsage = async () => {
    const { parseUsage } = src('build/memoryUsage.js');
    const parsedUsage = JSON.stringify(parseUsage(AVR_SIZE_OUTPUT));
    const expectedUsage = JSON.stringify({
        flash: { used: 3960, percent: 13, max: 28672 },
        ram: { used: 156, percent: 6, max: 2560 },
    });

    check('both lines read', parsedUsage === expectedUsage, parsedUsage);
    check('without size lines: nothing', Object.keys(parseUsage('Used library EEPROM\n')).length === 0);

    const dir = createProjectDir({ board: 'arduino:avr:leonardo' });
    const project = openProject(dir);
    const received = { options: {} };
    const outputChunks = [AVR_SIZE_OUTPUT.slice(0, 40), AVR_SIZE_OUTPUT.slice(40, 150), AVR_SIZE_OUTPUT.slice(150)];

    stub(src('cli/cli.js'), 'runWithProgress', async (args, options) => {
        received.options = options;

        for (const chunk of outputChunks) {
            options.onOutput(chunk);
        }

        return true;
    });

    await src('build/build.js').build(project);

    const rememberedUsage = src('build/memoryUsage.js').getUsage(project);

    check('compile runs with English output', received.options.extraEnv?.ARDUINO_LOCALE === 'en');
    check('build remembers the usage per project', rememberedUsage.ram?.max === 2560, JSON.stringify(rememberedUsage));

    src('build/memoryUsage.js').saveUsageFromOutput(project, 'Error during build: exit status 1');

    const usageAfterFailure = src('build/memoryUsage.js').getUsage(project);

    check('failed build: usage of the last good build stays', usageAfterFailure.flash?.used === 3960);

    const { globalState } = createContext();

    src('build/memoryUsage.js').loadSavedUsage(globalState);
    src('build/memoryUsage.js').saveUsageFromOutput(project, AVR_SIZE_OUTPUT);
    restartExtension();
    src('build/memoryUsage.js').loadSavedUsage(globalState);

    check(
        'after a restart: usage of the last build still known',
        src('build/memoryUsage.js').getUsage(project).flash?.used === 3960,
    );
};

// Real linker output of the ESP32 core 3.3 (xtensa binutils), paths pointing into dir.
// Newer binutils put the section between line and message, lines with "ld.exe:" only name the object file.
const newerLinkerOutput = () => {
    const dir = createProjectDir({ board: 'esp32:esp32:esp32' });
    const sketchFile = path.join(dir, 'code', 'code.ino');
    const linkerPath = 'C:/sot/boards/packages/esp32/tools/esp-x32/2512/bin/../xtensa-esp-elf/bin/ld.exe';
    const objectFile = path.join(dir, 'build', 'sketch', 'code.ino.cpp.o');
    const linkerOutput = [
        `${linkerPath}: ${objectFile}:(.literal._Z4loopv+0x0): undefined reference to \`foo()'`,
        `${linkerPath}: ${objectFile}: in function \`loop()':`,
        `${dir}${path.sep}code/code.ino:5:(.text._Z4loopv+0x3): undefined reference to \`foo()'`,
        'collect2.exe: error: ld returned 1 exit status',
    ];

    const diagnosticsByFile = src('build/problems.js').parseProblems(linkerOutput.join('\r\n'), dir);
    const [sketchDiagnostic] = diagnosticsByFile.get(sketchFile) ?? [];
    const files = [...diagnosticsByFile.keys()].join(' | ');

    check('only the sketch, not the object file', diagnosticsByFile.size === 1 && Boolean(sketchDiagnostic), files);
    check('line 5, 0-based 4', sketchDiagnostic?.range.startLine === 4, sketchDiagnostic?.range.startLine);
    check('message without the section', sketchDiagnostic?.message === "undefined reference to `foo()'");
};

module.exports = [
    ['problems view', problemsView],
    ['linker errors of newer binutils', newerLinkerOutput],
    ['memory usage', memoryUsage],
];
