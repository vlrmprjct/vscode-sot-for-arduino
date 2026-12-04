'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir } = require('../support/helpers');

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

    check('board option with the value from arduino.json', formatRow(processorRow) === 'Processor=ATmega328P (Old Bootloader)');
    check('click changes exactly this option', processorRow.command.command === 'arduinoSot.boardOption' && isThisOption);

    state.answers.push('ATmega328P');
    await src('board/boardSelection.js').selectBoardOption(openProject(dir), 'cpu');

    const savedConfiguration = openProject(dir).config.configuration;

    check('option written to arduino.json', savedConfiguration === 'cpu=atmega328', savedConfiguration);

    await provider.getChildren(optionsRow);

    check('board details once per board', cliCalls.join() === 'board details -b arduino:avr:nano', cliCalls.join(' | '));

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

    check('one change: project read once for status bar and project view', projectLoads.count === 1, projectLoads.count);
};

module.exports = [['project view', projectView], ['project read once per change', projectReadOncePerChange]];
