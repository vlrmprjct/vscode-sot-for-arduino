'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EXTENSION_DIR, state, src, check } = require('./toolkit');

// Real output of arduino-cli 1.6 (Leonardo) with ARDUINO_LOCALE=en
const AVR_SIZE_OUTPUT = [
    'Sketch uses 3960 bytes (13%) of program storage space. Maximum is 28672 bytes.',
    'Global variables use 156 bytes (6%) of dynamic memory, leaving 2404 bytes for local variables. Maximum is 2560 bytes.',
    '',
].join('\n');

// Real upload with --verbose (Leonardo, build cache filled), paths and long lines shortened
const VERBOSE_UPLOAD_OUTPUT = [
    'FQBN: arduino:avr:leonardo',
    String.raw`Using board 'leonardo' from platform in folder: C:\sot\boards\packages\arduino\hardware\avr\1.8.8`,
    '',
    'Detecting libraries used...',
    String.raw`Using cached library dependencies for file: C:\project\build\sketch\code.ino.cpp.merged`,
    'Alternatives for SPI.h: [SPI@1.0]',
    'ResolveLibrary(SPI.h)',
    '  -> candidates: [SPI@1.0]',
    String.raw`C:\sot\boards\packages\arduino\tools\avr-gcc\7.3.0/bin/avr-g++ -c -g -Os -w -std=gnu++11 -fpermissive`,
    'Generating function prototypes...',
    'Using cached sketch with function prototypes.',
    'Compiling sketch...',
    String.raw`Using previously compiled file: C:\project\build\sketch\code.ino.cpp.o`,
    'Compiling libraries...',
    'Compiling library "SPI"',
    String.raw`Using previously compiled file: C:\project\build\libraries\SPI\SPI.cpp.o`,
    'Compiling core...',
    String.raw`Using previously compiled file: C:\project\build\core\core.a`,
    'Linking everything together...',
    String.raw`"C:\\sot\\boards\\packages\\arduino\\tools\\avr-gcc\\7.3.0/bin/avr-gcc" -w -Os -g -flto -mmcu=atmega32u4`,
    String.raw`Using library SPI at version 1.0 in folder: C:\sot\boards\packages\arduino\hardware\avr\1.8.8\libraries\SPI `,
    String.raw`"C:\\sot\\boards\\packages\\arduino\\tools\\avr-gcc\\7.3.0/bin/avr-size" -A "C:\\project\\build/code.ino.elf"`,
    'Sketch uses 7012 bytes (24%) of program storage space. Maximum is 28672 bytes.',
    'Performing 1200-bps touch reset on serial port COM20',
    'Waiting for upload port...',
    'Upload port found on COM21',
    String.raw`"C:\sot\boards\packages\arduino\tools\avrdude\8.0.0/bin/avrdude" "-CC:\sot\avrdude.conf" -v -V -patmega32u4`,
    'Avrdude version 8.0-arduino.1',
    'Using port            : COM21',
    'Device signature = 1E 95 87 (ATmega32U4)',
    'Writing | ################################################## | 100% 0.54s',
    '7012 bytes of flash written',
    'Avrdude done.  Thank you.',
    '',
    'Used library Version Path',
    String.raw`SPI          1.0     C:\sot\boards\packages\arduino\hardware\avr\1.8.8\libraries\SPI`,
].join('\n');

const createdTempDirs = [];


const readExtensionJson = (file) => {
    return JSON.parse(fs.readFileSync(path.join(EXTENSION_DIR, file), 'utf8'));
};

const readJsonFile = (file) => {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
};

const writeJsonFile = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(content));
};

const createTempDir = (prefix) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));

    createdTempDirs.push(dir);
    return dir;
};

// Windows keeps an executable locked for a moment after its process ended (EPERM)
const removeDir = (dir) => {
    fs.rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
    });
};

const removeTempDirs = () => {
    createdTempDirs.splice(0).forEach(removeDir);
};

const createProjectDir = (config, sketchName = 'code.ino') => {
    const dir = createTempDir('sot-project-');

    fs.mkdirSync(path.join(dir, 'code'));
    fs.writeFileSync(path.join(dir, 'code', sketchName), '');

    writeJsonFile(path.join(dir, '.vscode', 'arduino.json'), {
        sketch: `code/${sketchName}`,
        ...config,
    });

    return dir;
};

const openProject = (dir, sketchName = 'code.ino') => {
    state.activeFile = path.join(dir, 'code', sketchName);
    src('project/projects.js').rememberActiveProject();

    return src('project/projects.js').loadActiveProject();
};

// Real gcc and linker output of arduino-cli 1.6 (Leonardo) on Windows, paths pointing into dir.
// CRLF and mixed slashes as in the original. With path.sep the same lines are those of Linux and macOS,
// where arduino-cli writes "/" only.
const createGccOutput = (dir, libraryDir) => {
    const sep = path.sep;

    return [
        `${dir}${sep}code${sep}helper.cpp: In function 'int helper()':`,
        `${dir}${sep}code${sep}helper.cpp:2:10: error: 'x' was not declared in this scope`,
        '   return x;',
        '          ^',
        `${dir}${sep}code${sep}code.ino:5:3: error: 'undefinedThing' was not declared in this scope`,
        `${dir}${sep}code${sep}code.ino:4:7: warning: unused variable 'unused' [-Wunused-variable]`,
        `${dir}${sep}code${sep}code.ino:9:3: error: 'missing' was not declared in this scope`,
        `${dir}${sep}code${sep}code.ino:9:3: note: suggested alternative: 'isinf'`,
        `${dir}${sep}code${sep}code.ino:9:3: error: 'missing' was not declared in this scope`,
        `In file included from ${dir}${sep}code${sep}code.ino:1:0:`,
        `${libraryDir}${sep}EEPROM${sep}src/EEPROM.h:145:20: warning: 'EEPROM' defined but not used [-Wunused-variable]`,
        `${dir}${sep}code/code.ino:7: undefined reference to \`foo()'`,
        'collect2.exe: error: ld returned 1 exit status',
        'Error during build: exit status 1',
    ].join('\r\n');
};

const runAsCommand = (commandFunction, runAfterwards) => {
    const commandHandler = src('common/commandFlow.js').createCommandHandler(commandFunction, runAfterwards);

    return commandHandler();
};

// A local run without SoT folder skips the integration tests, in CI a skip would hide a broken setup step
const createSkippedTests = (reason) => {
    const skip = () => {
        check('integration tests run in CI', !process.env.CI, reason);
    };

    return [[`skipped: ${reason}`, skip]];
};

// The error of a synchronous call, null if it does not throw
const catchError = (run) => {
    try {
        run();
        return null;
    } catch (error) {
        return error;
    }
};

module.exports = {
    AVR_SIZE_OUTPUT,
    VERBOSE_UPLOAD_OUTPUT,
    readExtensionJson,
    readJsonFile,
    writeJsonFile,
    createTempDir,
    removeDir,
    removeTempDirs,
    createProjectDir,
    openProject,
    createGccOutput,
    runAsCommand,
    createSkippedTests,
    catchError,
};
