'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src, createContext, fileChanged } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir, writeJsonFile } = require('../support/helpers');

const PROCESSOR_OPTION = {
    option: 'cpu',
    option_label: 'Processor',
    values: [
        { value: 'atmega328', value_label: 'ATmega328P', selected: true },
        { value: 'atmega328old', value_label: 'ATmega328P (Old Bootloader)' },
    ],
};


const formatRow = (item) => {
    return `${item.label}=${item.description}`;
};

const projectView = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano', port: 'COM10', configuration: 'cpu=atmega328old' });
    const cliCalls = [];

    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('monitor/monitor.js').initMonitor(createContext().workspaceState);

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return { config_options: [PROCESSOR_OPTION] };
    });

    const provider = src('views/projectView.js').register(createContext());
    const rows = await provider.getChildren();
    const optionsRow = rows.find((row) => row.id.endsWith('|options'));

    const [processorRow] = await provider.getChildren(optionsRow);

    const isThisOption = processorRow.command.arguments.join() === 'cpu';

    check('board option value from arduino.json', formatRow(processorRow) === 'Processor=ATmega328P (Old Bootloader)');
    check('click changes this option', processorRow.command.command === 'arduinoSot.boardOption' && isThisOption);

    state.answers.push('ATmega328P');
    await src('board/boardSelection.js').selectBoardOption(openProject(dir), 'cpu');

    const savedConfiguration = openProject(dir).config.configuration;

    check('option written to arduino.json', savedConfiguration === 'cpu=atmega328', savedConfiguration);

    await provider.getChildren(optionsRow);

    check('board details once per board', cliCalls.join() === 'board details -b arduino:avr:nano', cliCalls);

    state.activeFile = '';
    removeDir(dir);
    src('views/projectChanges.js').notifyChange();

    const rowsWithoutProject = await provider.getChildren();
    const isEmpty = rowsWithoutProject.length === 0 && state.treeViews['arduinoSot.project'].description === '';

    check('without a project: empty (welcome text), no name', isEmpty);
};

const projectReadOncePerChange = async () => {
    const dir = createProjectDir({ board: 'arduino:avr:nano' });
    const projects = src('project/projects.js');
    const { loadActiveProject } = projects;
    const projectLoads = { count: 0 };

    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('monitor/monitor.js').initMonitor(createContext().workspaceState);
    src('views/statusBar.js').createStatusBar(createContext());

    const provider = src('views/projectView.js').register(createContext());

    stub(projects, 'loadActiveProject', () => {
        projectLoads.count += 1;
        return loadActiveProject();
    });
    src('views/projectChanges.js').notifyChange();
    await provider.getChildren();

    check('one change: project read once for all views', projectLoads.count === 1, projectLoads.count);
};

// arduino.json changed outside (by hand, by git): status bar and project view follow it
const projectFileChangedOutside = () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno', port: 'COM7' });
    const configFile = path.join(dir, '.vscode', 'arduino.json');
    const projectChanges = src('views/projectChanges.js');
    const shownProjects = [];
    const watcherStates = [];

    openProject(dir);
    stub(src('board/portWatcher.js'), 'setProjectActive', (isProjectActive) => watcherStates.push(isProjectActive));
    projectChanges.watchForChanges(createContext());
    projectChanges.onDidChange((project) => shownProjects.push(project));

    writeJsonFile(configFile, { sketch: 'code/code.ino', board: 'arduino:avr:uno', port: 'COM9' });
    fileChanged('change', configFile);

    const shownPort = shownProjects.at(-1)?.config.port;

    check('changed by hand: the new port is shown', shownPort === 'COM9', shownPort);

    fs.rmSync(configFile);
    fileChanged('delete', configFile);

    check('deleted: no project shown', shownProjects.at(-1) === null, shownProjects.at(-1));
    check('deleted: port watcher stopped', watcherStates.at(-1) === false, watcherStates);
};

const projectViewInExplorer = () => {
    const firstDir = createProjectDir({ board: 'arduino:avr:nano' });
    const secondDir = createProjectDir({ board: 'arduino:avr:uno' });
    const viewIds = [
        'arduinoSot.project',
        'arduinoSot.projectInExplorer',
    ];
    const formatDescriptions = () => {
        return viewIds.map((viewId) => state.treeViews[viewId]?.description).join();
    };

    openProject(firstDir);
    src('views/projectView.js').register(createContext());

    const firstName = path.basename(firstDir);

    check('both views show the project', formatDescriptions() === `${firstName},${firstName}`, formatDescriptions());

    openProject(secondDir);
    src('views/projectChanges.js').notifyChange();

    const secondName = path.basename(secondDir);

    check('other project: both follow', formatDescriptions() === `${secondName},${secondName}`, formatDescriptions());
};

module.exports = [
    ['project view', projectView],
    ['project view in the Explorer', projectViewInExplorer],
    ['project read once per change', projectReadOncePerChange],
    ['project file changed outside', projectFileChangedOutside],
];
