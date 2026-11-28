'use strict';

const fs = require('fs');
const path = require('path');
const { state, check, src, findSotFolder } = require('../support/toolkit');
const { openProject } = require('../support/helpers');

const SOT_FOLDER = findSotFolder();
const PROJECTS_DIR = path.join(__dirname, '..', 'projects');


const isCliAvailable = () => {
    return Boolean(SOT_FOLDER) && fs.existsSync(path.join(SOT_FOLDER, 'cli'));
};

const compileProject = (projectName) => {
    return async () => {
        state.root = SOT_FOLDER;

        const project = openProject(path.join(PROJECTS_DIR, projectName));

        await src('build/build.js').build(project);

        const { flash } = src('build/memoryUsage.js').getUsage(project);

        check(`${projectName}: compiled, flash usage known`, flash?.percent > 0, `${flash?.percent} %`);
    };
};

const skipped = () => { };

module.exports = isCliAvailable()
    ? [
        ['Uno', compileProject('uno')],
        ['Leonardo', compileProject('leonardo')],
        ['ATtiny85 (ATTinyCore)', compileProject('attiny85')],
        ['ATtiny85 blink (ATTinyCore)', compileProject('attiny85-blink')],
    ]
    : [
        ['skipped: no SoT folder set up (VS Code setting arduinoSot.root or ARDUINO_SOT)', skipped],
    ];
