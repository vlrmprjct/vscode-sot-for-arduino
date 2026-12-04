'use strict';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { state, stub, check, src, createContext, restartExtension } = require('../support/toolkit');
const { createProjectDir, createTempDir, openProject } = require('../support/helpers');

const letPromisesRun = () => new Promise((resolve) => setImmediate(resolve));


const compileGoesOnAfterBoardChoice = async () => {
    const dir = createProjectDir({});
    const compiledBoards = [];

    src('extension.js').activate(createContext());
    openProject(dir);
    stub(src('setup/sotSetup.js'), 'ensureSetup', async () => { });
    stub(src('board/boardSelection.js'), 'selectBoard', async (project) => project.setBoard('arduino:avr:uno'));
    stub(src('cli/cli.js'), 'runWithProgress', async (args) => {
        compiledBoards.push(args[args.indexOf('-b') + 1]);
        return true;
    });

    await state.registered.get('arduinoSot.compile')();

    check('without board: board chosen, then compiled', compiledBoards.join() === 'arduino:avr:uno', compiledBoards);
};

// Windows ignores the case of paths, the sketch in arduino.json may be written in another case
const sketchInOtherCase = () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno' });
    const sketchFile = path.join(dir, 'code', 'code.ino');
    const otherCaseFile = path.join(dir, 'CODE', 'code.ino');

    state.activeFile = process.platform === 'win32' ? otherCaseFile : sketchFile;
    src('project/projects.js').rememberActiveProject();

    const project = src('project/projects.js').loadActiveProject();

    check('sketch path in another case: still its project', project?.dir === dir, project?.dir);
};

const brokenWatchOutput = () => {
    const readings = [];
    const { WatchOutput } = src('board/watchOutput.js');
    const output = new WatchOutput({
        onEvent: (event) => readings.push(`${event.eventType} ${event.port.address}`),
        onDiscoveriesRunning: () => readings.push('discoveries running'),
    });
    const brokenOutput = [
        '{"level":"debug","msg":"cut off',
        '{',
        '  "eventType": "add",,',
        '}',
        '{',
        '  "eventType": "add",',
        '  "port": { "address": "COM15" }',
        '}',
        '',
    ];

    output.readText(brokenOutput.join('\r\n'));

    check('broken log line and report: skipped, the next report counts', readings.join() === 'add COM15', readings);
};

// The test runner switches the watcher off, a fresh module has the real one; its timers never fire here
const queriesAfterInstallation = async () => {
    restartExtension();
    state.root = createTempDir('sot-root');

    const cli = src('cli/cli.js');
    const portWatcher = src('board/portWatcher.js');
    const watchers = [];
    const isDone = (promise) => Promise.race([promise.then(() => true), letPromisesRun().then(() => false)]);
    const pluggedIn = ['{', '  "eventType": "add",', '  "port": { "address": "COM14" }', '}', ''].join('\n');

    fs.mkdirSync(path.dirname(cli.getDirs().cli), { recursive: true });
    fs.writeFileSync(cli.getDirs().cli, '');
    stub(global, 'setTimeout', () => ({}));
    stub(cli, 'stopProcess', () => { });
    stub(cli, 'spawnCli', () => {
        const watcher = Object.assign(new EventEmitter(), { stdout: new EventEmitter() });

        watchers.push(watcher);
        return watcher;
    });

    portWatcher.setProjectActive(true);
    watchers[0].stdout.emit('data', pluggedIn);
    await portWatcher.runPaused(async () => { });

    check('installation done: watcher runs again', watchers.length === 2, watchers.length);
    check('installation done: queries do not wait for the port again', await isDone(cli.waitForQueries()));
};

module.exports = [
    ['queries after an installation', queriesAfterInstallation],
    ['broken watcher output', brokenWatchOutput],
    ['compile goes on after the board choice', compileGoesOnAfterBoardChoice],
    ['sketch path in another case', sketchInOtherCase],
];
