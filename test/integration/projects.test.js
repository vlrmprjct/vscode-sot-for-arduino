'use strict';

const fs = require('fs');
const path = require('path');
const { state, check, src, findSotFolder } = require('../support/toolkit');
const { createProjectDir, openProject, createSkippedTests } = require('../support/helpers');

const SOT_FOLDER = findSotFolder();

// Serial and a pin: the core, its variant and a library of the core are compiled and linked
const BLINK_SKETCH = [
    'void setup() {',
    '    Serial.begin(9600);',
    '    pinMode(LED_BUILTIN, OUTPUT);',
    '}',
    '',
    'void loop() {',
    '    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));',
    '    Serial.println(millis());',
    '    delay(500);',
    '}',
    '',
].join('\n');

// Uno: the standard case. ATtiny85: a core of another vendor, with board options in the FQBN.
const PROJECTS = [
    [
        'Uno',
        { board: 'arduino:avr:uno' },
    ],
    [
        'ATtiny85 (ATTinyCore, board options)',
        { board: 'ATTinyCore:avr:attinyx5', configuration: 'chip=85,clock=8internal' },
    ],
];


const isCliAvailable = () => {
    return Boolean(SOT_FOLDER) && fs.existsSync(path.join(SOT_FOLDER, 'cli'));
};

// The sketch is written into a temp folder, nothing of the repository or the computer is used
const compileProject = (projectConfig) => {
    return async () => {
        state.root = SOT_FOLDER;

        const dir = createProjectDir({ output: 'build', ...projectConfig });

        fs.writeFileSync(path.join(dir, 'code', 'code.ino'), BLINK_SKETCH);

        const project = openProject(dir);

        await src('build/build.js').build(project);

        const { flash } = src('build/memoryUsage.js').getUsage(project);
        const intelliSenseFile = path.join(dir, '.vscode', 'c_cpp_properties.json');

        check('compiled, flash usage from the real compiler output', flash?.percent > 0, `${flash?.percent} %`);
        check('IntelliSense from the real compile commands', fs.existsSync(intelliSenseFile));
    };
};

module.exports = isCliAvailable()
    ? PROJECTS.map(([name, projectConfig]) => [name, compileProject(projectConfig)])
    : createSkippedTests('no SoT folder given in ARDUINO_SOT');
