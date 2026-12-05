'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject, readJsonFile, runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');

const CHANGES_PROJECT = { changesProject: true };


const createConfigUri = (projectDir) => {
    return vscode.Uri.file(path.join(projectDir, '.vscode', 'arduino.json'));
};

const createTwoProjects = () => {
    const firstDir = createProjectDir({ board: 'esp8266:esp8266:d1_mini' });
    const secondDir = createProjectDir({ board: 'arduino:avr:uno' });

    state.arduinoFiles.push(createConfigUri(firstDir), createConfigUri(secondDir));
    openProject(firstDir);

    return [firstDir, secondDir];
};

const openFileOfNoProject = (fileName) => {
    state.activeFile = path.join(os.tmpdir(), fileName);
    src('project/projects.js').rememberActiveProject();
};

const openTabWithoutFile = () => {
    state.activeFile = '';
    src('project/projects.js').rememberActiveProject();
};

const requireProjectToChange = async () => {
    const { requireActiveProject } = src('project/projects.js');
    const project = await runAsCommand(() => requireActiveProject(() => { }, CHANGES_PROJECT));

    return project?.dir;
};


const guessedProjectIsAsked = async () => {
    const [firstDir, secondDir] = createTwoProjects();

    openFileOfNoProject('settings.json');
    state.answers.push(path.basename(secondDir));

    check('file of no project: the project to change is asked', await requireProjectToChange() === secondDir);
    check('same file again: the answer counts, no second question', await requireProjectToChange() === secondDir);

    const shownProject = src('project/projects.js').loadActiveProject()?.dir;

    check('status bar and views follow the answer', shownProject === secondDir, shownProject);

    openFileOfNoProject('other.txt');
    state.answers.push(undefined);

    check('another file of no project: asked again, Esc changes nothing', await requireProjectToChange() === undefined);

    openTabWithoutFile();
    state.answers.push(path.basename(firstDir));
    await requireProjectToChange();
    openFileOfNoProject('settings.json');
    openTabWithoutFile();
    state.answers.push(undefined);

    check('tab without a file, later again: asked again', await requireProjectToChange() === undefined);
};

const knownProjectIsNotAsked = async () => {
    const [firstDir, secondDir] = createTwoProjects();

    openProject(secondDir);

    check('file of a project: no question', await requireProjectToChange() === secondDir);

    state.arduinoFiles.splice(1);
    openProject(firstDir);
    openFileOfNoProject('settings.json');

    check('only one project in the workspace: no question', await requireProjectToChange() === firstDir);
};

const missingBoardAsksForTheProject = async () => {
    const dirWithoutBoard = createProjectDir({});
    const otherDir = createProjectDir({});
    const boardSelectedFor = [];
    const compiledDirs = [];

    src('extension.js').activate(createContext());
    state.arduinoFiles.push(createConfigUri(dirWithoutBoard), createConfigUri(otherDir));
    openProject(dirWithoutBoard);
    openFileOfNoProject('settings.json');
    state.answers.push(path.basename(otherDir));
    stub(src('setup/sotSetup.js'), 'ensureSetup', async () => { });
    stub(src('board/boardSelection.js'), 'selectBoard', async (project) => {
        boardSelectedFor.push(project.dir);
        project.setBoard('arduino:avr:uno');
    });
    stub(src('cli/cli.js'), 'runWithProgress', async (args, options) => compiledDirs.push(options.cwd));

    await state.registered.get('arduinoSot.compile')();

    check(
        'compile of a guessed project without board: the project is asked before the board',
        boardSelectedFor.join() === otherDir,
        `${boardSelectedFor.join()} | ${state.said.join(' | ')}`,
    );
    check('board chosen: the compile goes on for that project', compiledDirs.join() === otherDir, compiledDirs);
};

const useCachedBoards = async (root) => {
    const { globalState } = createContext();

    state.root = root;
    await globalState.update('cache.boardNames', {
        root: src('cli/cli.js').getRoot(),
        names: [['arduino:avr:leonardo', 'Arduino Leonardo'], ['arduino:avr:uno', 'Arduino Uno']],
    });
    src('board/boardData.js').initBoardData(globalState);
    stub(src('cli/cli.js'), 'runJson', async () => {
        return { detected_ports: [] };
    });
};

const setUpLeavesTheLastProjectAlone = async () => {
    const [firstDir, secondDir] = createTwoProjects();

    await useCachedBoards(firstDir);
    openFileOfNoProject('settings.json');
    state.answers.push('Arduino Uno');

    await runAsCommand(() => src('board/boardSelection.js').setUpProject());

    const { board } = readJsonFile(path.join(firstDir, '.vscode', 'arduino.json'));

    check(
        'set up with a file of no project: the last active project keeps its board',
        board === 'esp8266:esp8266:d1_mini',
        board,
    );
};

const boardOfAChangedFileIsWritten = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno' });
    const project = openProject(dir);
    const changedMeanwhile = {
        ...readJsonFile(project.file),
        board: 'arduino:avr:leonardo',
        configuration: 'cpu=leonardo_option',
    };

    await useCachedBoards(dir);
    state.answers.push('Arduino Uno');
    fs.writeFileSync(project.file, JSON.stringify(changedMeanwhile));
    await src('board/boardSelection.js').selectBoard(project);

    const { board, configuration } = readJsonFile(project.file);

    check('board chosen after the file was changed: the chosen board is written', board === 'arduino:avr:uno', board);
    check('board chosen after the file was changed: options of the other board removed', !configuration, configuration);
};

const updateReadsTheFileAgain = () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno' });
    const project = openProject(dir);
    const changedMeanwhile = { ...readJsonFile(project.file), prebuild: 'node version.js' };

    fs.writeFileSync(project.file, JSON.stringify(changedMeanwhile));
    project.update({ port: 'COM3' });

    const savedConfig = readJsonFile(project.file);

    check(
        'change of the file while a selection was open: kept',
        savedConfig.prebuild === 'node version.js' && savedConfig.port === 'COM3',
        JSON.stringify(savedConfig),
    );
};

module.exports = [
    ['guessed project is asked before a change', guessedProjectIsAsked],
    ['project of the open file is not asked', knownProjectIsNotAsked],
    ['missing board asks for the project first', missingBoardAsksForTheProject],
    ['board of a changed file is written', boardOfAChangedFileIsWritten],
    ['set up leaves the last project alone', setUpLeavesTheLastProjectAlone],
    ['update reads the file again', updateReadsTheFileAgain],
];
