'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { state, stub, check, src, createContext, restartExtension } = require('../support/toolkit');
const {
    createProjectDir,
    openProject,
    readExtensionJson,
    readJsonFile,
    removeDir,
    runAsCommand,
} = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');

const LEONARDO_ON_COM7 = {
    port: {
        address: 'COM7',
        protocol_label: 'Serial Port (USB)',
    },
    matching_boards: [{
        name: 'Arduino Leonardo',
        fqbn: 'arduino:avr:leonardo',
    }],
};


const projectFile = () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        configuration: 'cpu=atmega328',
    });
    const project = openProject(dir);

    check('active project from the open file', project?.dir === dir);
    check('fqbn includes the board options', project.fqbn === 'arduino:avr:nano:cpu=atmega328', project.fqbn);

    project.saveBoardOptions({
        ...project.boardOptions,
        bootloader: 'old',
    });
    project.update({
        port: 'COM9',
        programmer: undefined,
    });

    const savedConfig = readJsonFile(project.file);

    check('options are written to arduino.json', savedConfig.configuration === 'cpu=atmega328,bootloader=old');
    check('update() writes several fields', savedConfig.port === 'COM9' && !('programmer' in savedConfig));

    state.activeFile = path.join(os.tmpdir(), 'unrelated.txt');

    check('project stays active for a file outside of it', src('project/projects.js').loadActiveProject()?.dir === dir);

    removeDir(dir);
};

const boardSelection = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        port: 'COM3',
    });
    const { globalState } = createContext();
    const cliCalls = [];
    const connected = { ports: [LEONARDO_ON_COM7] };

    state.root = dir;

    await globalState.update('cache.boardNames', {
        root: src('cli/cli.js').getRoot(),
        names: [
            ['arduino:avr:leonardo', 'Arduino Leonardo'],
            ['arduino:avr:uno', 'Arduino Uno'],
        ],
    });

    src('board/boardData.js').initBoardData(globalState);

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return { detected_ports: connected.ports };
    });

    state.answers.push('$(plug) Arduino Leonardo');
    await src('board/boardSelection.js').selectBoard(openProject(dir));

    const [boardPick] = state.quickPicks;
    const savedConfig = openProject(dir).config;

    check(
        'board: opens at once with the cached boards',
        boardPick.opened.busy && boardPick.opened.items.length === 2,
        boardPick.opened.items.length,
    );
    check('board: no "board listall" with a filled cache', cliCalls.join() === 'board list', cliCalls.join());
    check(
        'board: connected board on top after the search',
        boardPick.items[0].label === '$(plug) Arduino Leonardo' && !boardPick.busy,
    );
    check(
        'board: board and its port saved',
        savedConfig.board === 'arduino:avr:leonardo' && savedConfig.port === 'COM7',
        `${savedConfig.board} ${savedConfig.port}`,
    );

    connected.ports = [];
    await runAsCommand(() => src('board/boardSelection.js').selectPort(openProject(dir)));

    const [, portPick] = state.quickPicks;
    const openedPorts = portPick.opened.items.map((item) => item.label).join();
    const showsHint = portPick.placeholder === 'No port found. Is the board connected?' && state.said.length === 0;

    check('port: opens at once with the last search', openedPorts === 'COM7', openedPorts);
    check('port: none found → hint in the selection, no dialog', showsHint, portPick.placeholder);
    check('port: ESC keeps the port', openProject(dir).config.port === 'COM7');

    removeDir(dir);
};

const projectAfterRestart = () => {
    const firstDir = createProjectDir({ board: 'arduino:avr:uno' });
    const secondDir = createProjectDir({ board: 'arduino:avr:nano' });
    const { workspaceState } = createContext();

    const startWithoutOpenFile = () => {
        restartExtension();
        state.activeFile = '';
        src('project/projects.js').initProjects(workspaceState);

        return src('project/projects.js').loadActiveProject()?.dir;
    };

    state.workspaceFolders.push({ uri: vscode.Uri.file(firstDir) }, { uri: vscode.Uri.file(secondDir) });

    check('nothing remembered: first project of the workspace', startWithoutOpenFile() === firstDir);

    openProject(secondDir);

    check('last active project restored after a restart', startWithoutOpenFile() === secondDir);

    removeDir(firstDir);
    removeDir(secondDir);
};

const arduinoWorkspaceDetection = async () => {
    const { watchArduinoWorkspace } = src('project/arduinoWorkspace.js');

    await watchArduinoWorkspace(createContext());

    check(
        'workspace without .ino or arduino.json: package views hidden',
        state.contextKeys['arduinoSot.isArduinoWorkspace'] === false,
    );

    state.arduinoFiles.push(vscode.Uri.file(path.join(os.tmpdir(), 'blink', 'blink.ino')));
    await watchArduinoWorkspace(createContext());

    check('workspace with a sketch: views shown', state.contextKeys['arduinoSot.isArduinoWorkspace'] === true);

    const manifest = readExtensionJson('package.json');
    const activationEvents = manifest.activationEvents.join();

    check(
        'starts only in Arduino workspaces, not with every VS Code window',
        !activationEvents.includes('onStartupFinished') && activationEvents.includes('workspaceContains'),
        activationEvents,
    );
};

const secondSketchInProjectFolder = () => {
    const dir = createProjectDir({ programmer: 'arduinoasisp' });
    const otherSketch = path.join(dir, 'other', 'other.ino');
    const projects = src('project/projects.js');

    fs.mkdirSync(path.dirname(otherSketch));
    fs.writeFileSync(otherSketch, '');
    stub(vscode.workspace, 'getWorkspaceFolder', () => {
        return { uri: vscode.Uri.file(dir) };
    });
    state.activeFile = otherSketch;

    check('second sketch in a project folder is not part of that project', projects.loadActiveProject() === null);

    const otherProject = projects.createProjectForActiveSketch();

    check('its project goes to its own folder', otherProject.dir === path.dirname(otherSketch), otherProject.dir);
    check('first project is not overwritten', readJsonFile(openProject(dir).file).programmer === 'arduinoasisp');

    removeDir(dir);
};

const existingProjectFileStays = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno' });
    const projects = src('project/projects.js');
    const configFile = path.join(dir, '.vscode', 'arduino.json');
    const brokenConfig = '{ "board": ';

    openProject(dir);
    fs.writeFileSync(configFile, brokenConfig);

    await runAsCommand(() => projects.requireActiveProject());

    const [message] = state.said;

    check('broken arduino.json: error with the file, no "set up" offer', message.includes(configFile), message);

    await runAsCommand(() => projects.createProjectForActiveSketch());

    check('set up never overwrites arduino.json', fs.readFileSync(configFile, 'utf8') === brokenConfig, state.said[1]);

    removeDir(dir);
};

module.exports = [
    ['project file', projectFile],
    ['second sketch in a project folder', secondSketchInProjectFolder],
    ['existing project file stays', existingProjectFileStays],
    ['Arduino workspace detection', arduinoWorkspaceDetection],
    ['project after a restart', projectAfterRestart],
    ['board selection', boardSelection],
];
