'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const {
    VERBOSE_UPLOAD_OUTPUT,
    createProjectDir,
    openProject,
    readJsonFile,
    runAsCommand,
} = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const buildArguments = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:leonardo',
        port: 'COM10',
        buildPreferences: [['build.usb_product', '"X"']],
    });
    const cliCalls = [];

    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        cliCalls.push(args);
        return true;
    });

    const { build } = src('build/build.js');

    await build(openProject(dir));
    await build(openProject(dir), { upload: true });

    const [compileArgs, uploadArgs] = cliCalls;
    const expectedCompileArgs = [
        'compile',
        '-b',
        'arduino:avr:leonardo',
        '--build-path',
        path.join(dir, 'build'),
        '--build-property',
        'build.usb_product="X"',
        path.join(dir, 'code'),
    ];
    const uploadPort = uploadArgs[uploadArgs.indexOf('-p') + 1];

    check(
        'compile: board, build folder, build property, sketch folder',
        compileArgs.join(' ') === expectedCompileArgs.join(' '),
        compileArgs.join(' '),
    );
    check('upload: additionally -u -p COM10', uploadArgs.includes('-u') && uploadPort === 'COM10');
};

const sketchRename = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno' }, 'main.ino');
    const oldFile = path.join(dir, 'code', 'main.ino');
    const newFile = path.join(dir, 'code', 'code.ino');

    stub(src('cli/cli.js'), 'runWithProgress', async () => true);
    stub(vscode.workspace, 'saveAll', async () => {
        fs.writeFileSync(oldFile, 'unsaved change');
        return true;
    });
    state.answers.push('Rename');

    await src('build/build.js').build(openProject(dir, 'main.ino'));

    const savedConfig = readJsonFile(path.join(dir, '.vscode', 'arduino.json'));
    const sketchText = fs.existsSync(newFile) ? fs.readFileSync(newFile, 'utf8') : '';

    check('main.ino renamed to code.ino, with the unsaved change', sketchText === 'unsaved change', sketchText);
    check('no second sketch under the old name', !fs.existsSync(oldFile));
    check('arduino.json points to code.ino, with "/"', savedConfig.sketch === 'code/code.ino', savedConfig.sketch);
};

const buildOutputModes = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:leonardo' });
    const cliCalls = {};

    stub(src('cli/cli.js'), 'runWithProgress', async (args, options) => {
        cliCalls[state.buildOutput] = { args, showLine: options.showLine };
        return true;
    });

    const outputModes = ['normal', 'detailed', 'verbose'];

    for (const mode of outputModes) {
        state.buildOutput = mode;
        await src('build/build.js').build(openProject(dir));
    }

    const { normal, detailed, verbose } = cliCalls;

    check('normal: without --verbose, nothing filtered', !normal.args.includes('--verbose') && !normal.showLine);
    check('detailed: --verbose with a line filter', detailed.args.includes('--verbose') && Boolean(detailed.showLine));
    check('verbose: --verbose, nothing filtered', verbose.args.includes('--verbose') && !verbose.showLine);

    const uploadLines = VERBOSE_UPLOAD_OUTPUT.split('\n');
    const shownLines = uploadLines.filter(detailed.showLine);
    const isProgramCall = (line) => line.startsWith('"') || line.includes('/bin/avr-g++ ');
    const shownCalls = shownLines.filter(isProgramCall);
    const keepsSteps = ['Compiling library "SPI"', 'Linking everything together...', 'Upload port found on COM21']
        .every((line) => shownLines.includes(line));
    const keepsUploadTool = shownLines.some((line) => line.startsWith('Writing | ####'));

    check('detailed: hides program calls', shownCalls.length === 0, shownCalls);
    check('detailed: keeps the build steps, memory usage and upload tool', keepsSteps && keepsUploadTool);
};

const outputFilterAcrossChunks = () => {
    const showLine = (line) => !line.startsWith('hide');
    const outputFilter = new (src('cli/outputFilter.js').OutputFilter)(showLine);
    const chunks = ['first li', 'ne\nhide th', 'is\nlast line'];
    const shownText = chunks.map(outputFilter.filterText).join('') + outputFilter.flush();
    const passThrough = new (src('cli/outputFilter.js').OutputFilter)(undefined);

    check(
        'lines split across chunks are filtered as a whole',
        shownText === 'first line\nlast line',
        JSON.stringify(shownText),
    );
    check('without a filter the text passes unchanged', passThrough.filterText('a\nb') === 'a\nb');
};

const burnBootloader = async () => {
    const dir = createProjectDir({
        board: 'ATTinyCore:avr:attinyx5',
        configuration: 'chip=85',
        port: 'COM8',
        programmer: 'Arduino as ISP',
    });
    const cliCalls = [];
    const resumedMonitors = [];

    const burn = () => runAsCommand(() => src('build/build.js').burnBootloader(openProject(dir)));

    stub(src('cli/cli.js'), 'runJson', async () => ({ programmers: [{ id: 'arduinoasisp', name: 'Arduino as ISP' }] }));
    // The second burn fails
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => cliCalls.push(args.join(' ')) !== 2);
    stub(src('monitor/monitor.js'), 'suspendMonitor', () => 'monitor');
    stub(src('monitor/monitor.js'), 'resumeMonitor', (projectToReopen) => resumedMonitors.push(projectToReopen));

    state.answers.push('No');
    await burn();

    check('declined: arduino-cli not called', cliCalls.length === 0, cliCalls.join(' | '));

    await burn();

    const expectedCall = 'burn-bootloader -b ATTinyCore:avr:attinyx5:chip=85 -p COM8 -P arduinoasisp --verbose';

    check('confirmed: board options, port, programmer', cliCalls[0] === expectedCall, cliCalls[0]);

    await burn();

    check('monitor resumed, also after the failure', resumedMonitors.join() === 'monitor,monitor', resumedMonitors);
};

// The open output shows why (avrdude: can't open device), a message saying "see output" stayed until closed
const failedUploadInTheStatusBar = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno', port: 'COM10' });

    stub(src('cli/cli.js'), 'runWithProgress', async () => false);
    await runAsCommand(() => src('build/build.js').build(openProject(dir), { upload: true }));

    const statusText = state.statusMessages.join(' | ');
    const expectedText = `$(error) ${path.basename(dir)}: Upload failed`;

    check('failed upload: no message to close', state.said.length === 0, state.said);
    check('failed upload: said in the status bar', statusText === expectedText, statusText);
};

// A USBasp has no serial port, avrdude gets "-Pusb" from programmers.txt
const usbProgrammerWithoutPort = async () => {
    const dir = createProjectDir({ board: 'ATTinyCore:avr:attinyx5', configuration: 'chip=85', programmer: 'USBasp' });
    const cliCalls = [];
    const { build, burnBootloader: burn } = src('build/build.js');
    const usbaspList = {
        programmers: [{ id: 'usbasp', name: 'USBasp' }],
        detected_ports: [],
    };

    stub(src('cli/cli.js'), 'runJson', async () => usbaspList);
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        cliCalls.push(args.join(' '));
        return true;
    });

    state.answers.push('Without port');
    await runAsCommand(() => build(openProject(dir), { upload: true, programmer: true }));
    state.answers.push('Without port');
    await runAsCommand(() => burn(openProject(dir)));

    const [uploadCall, burnCall] = cliCalls;
    const isUploadWithoutPort = uploadCall?.includes(' -u -P usbasp ') && !uploadCall.includes(' -p ');
    const expectedBurnCall = 'burn-bootloader -b ATTinyCore:avr:attinyx5:chip=85 -P usbasp --verbose';

    check('upload using programmer: -u without -p', isUploadWithoutPort, uploadCall);
    check('burn bootloader: without -p', burnCall === expectedBurnCall, burnCall);
};

module.exports = [
    ['build arguments', buildArguments],
    ['USB programmer without port', usbProgrammerWithoutPort],
    ['sketch rename', sketchRename],
    ['build output modes', buildOutputModes],
    ['output filter across chunks', outputFilterAcrossChunks],
    ['burn bootloader', burnBootloader],
    ['failed upload in the status bar', failedUploadInTheStatusBar],
];
