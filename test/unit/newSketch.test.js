'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { vscode } = require('../support/vscodeMock');
const { createTempDir, removeDir, readJsonFile, runAsCommand } = require('../support/helpers');


const createSketch = (parentDir, projectName) => {
    state.answers.push(parentDir, projectName);

    return runAsCommand(() => src('project/newSketch.js').createNewSketch());
};

const newSketchInWorkspace = async () => {
    const parentDir = createTempDir('sot-new-');
    const projectDir = path.join(parentDir, 'Test Sketch');
    const sketchFile = path.join(projectDir, 'code', 'code.ino');
    const firstFolder = { uri: vscode.Uri.file(path.join(parentDir, 'Internetradio')) };

    state.newSketchFolder = 'code';
    state.workspaceFile = vscode.Uri.file(path.join(parentDir, 'projects.code-workspace'));
    state.workspaceFolders.push(firstFolder);

    stub(src('board/boardSelection.js'), 'selectBoard', async (project) => {
        project.update({ board: 'arduino:avr:uno' });
    });

    await createSketch(parentDir, ' Test Sketch ');

    const config = readJsonFile(path.join(projectDir, '.vscode', 'arduino.json'));
    const sketchText = fs.existsSync(sketchFile) ? fs.readFileSync(sketchFile, 'utf8') : '';
    const addedFolder = state.workspaceFolders[1]?.uri.fsPath;
    const hasSketchPath = config.sketch === 'code/code.ino';
    const hasBuildAndBoard = config.output === 'build' && config.board === 'arduino:avr:uno';

    check('setting "code": code/code.ino with setup and loop, name trimmed', sketchText.includes('void loop()'));
    check(
        'arduino.json: sketch, build folder, chosen board',
        hasSketchPath && hasBuildAndBoard,
        JSON.stringify(config),
    );
    check(
        'appended to the workspace, first folder stays first',
        state.workspaceFolders[0] === firstFolder && addedFolder === projectDir,
        addedFolder,
    );
    check('sketch opened in the editor', state.openedFiles.includes(sketchFile), state.openedFiles.join());

    const { validateInput } = state.inputBoxOptions;

    check('name of an existing folder is rejected', Boolean(validateInput('Test Sketch')));
    const rejectsInvalidNames = Boolean(validateInput('a/b')) && Boolean(validateInput(' '));

    check('invalid characters and empty name are rejected', rejectsInvalidNames);
    check('free name is accepted', validateInput('Other Sketch') === undefined);

    removeDir(parentDir);
};

const newSketchWithoutWorkspace = async () => {
    const parentDir = createTempDir('sot-new-');
    const projectDir = path.join(parentDir, 'Blink');

    state.workspaceFolders.push({ uri: vscode.Uri.file(path.join(parentDir, 'Other')) });

    stub(src('board/boardSelection.js'), 'selectBoard', async () => {
        throw new vscode.CancellationError();
    });

    await createSketch(parentDir, 'Blink');

    const config = readJsonFile(path.join(projectDir, '.vscode', 'arduino.json'));
    const [openFolder] = state.executedCommands;
    const isProjectWithoutBoard = Boolean(config.sketch) && !config.board;
    const isArduinoLayout = config.sketch === 'Blink.ino' && fs.existsSync(path.join(projectDir, 'Blink.ino'));
    const opensProjectFolder = openFolder?.command === 'vscode.openFolder' && openFolder.args[0].fsPath === projectDir;
    const opensNewWindow = openFolder?.args[1].forceNewWindow === true;

    check('setting empty: Blink\\Blink.ino like the Arduino IDE', isArduinoLayout, config.sketch);
    check('board selection skipped with Esc: project still created', isProjectWithoutBoard, JSON.stringify(config));
    check(
        'single folder window: opens in a new window',
        opensProjectFolder && opensNewWindow,
        JSON.stringify(openFolder),
    );

    removeDir(parentDir);
};

module.exports = [
    ['new sketch in a workspace', newSketchInWorkspace],
    ['new sketch without a workspace', newSketchWithoutWorkspace],
];
