'use strict';

const path = require('path');
const { state, stub, check, src, createContext, changeSettings } = require('../support/toolkit');
const { vscode } = require('../support/vscodeMock');
const { AVR_SIZE_OUTPUT, createProjectDir, openProject, readExtensionJson, removeDir } = require('../support/helpers');

const PROCESSOR_OPTION = {
    option: 'cpu',
    option_label: 'Processor',
    values: [
        {
            value: 'atmega328',
            value_label: 'ATmega328P',
            selected: true,
        },
        {
            value: 'atmega328old',
            value_label: 'ATmega328P (Old Bootloader)',
        },
    ],
};


const formatRow = (item) => {
    return `${item.label}=${item.description}`;
};

const projectView = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:nano',
        port: 'COM10',
        configuration: 'cpu=atmega328old',
    });
    const project = openProject(dir);
    const cliCalls = [];

    src('board/boardData.js').initBoardData(createContext().globalState);
    src('monitor/monitor.js').initMonitor(createContext().workspaceState);
    src('build/memoryUsage.js').saveUsageFromOutput(project, AVR_SIZE_OUTPUT.replace('(6%)', '(95%)'));

    stub(src('cli/cli.js'), 'runJson', async (args) => {
        cliCalls.push(args.join(' '));
        return { config_options: [PROCESSOR_OPTION] };
    });

    const provider = src('views/projectView.js').register(createContext());
    const rows = await provider.getChildren();
    const shownRows = rows.map(formatRow).join();
    const expectedRows = 'Board=arduino:avr:nano,Port=COM10,Programmer=not selected,Board options=,Flash=13 %,RAM=95 %,Monitor=115200 baud · off';
    const [boardRow, portRow, , optionsRow, , ramRow, monitorRow] = rows;

    check('rows of the project', shownRows === expectedRows, shownRows);
    check(
        'view title shows the project name',
        state.treeViews['arduinoSot.project'].description === path.basename(dir),
    );
    check(
        'rows open their selection',
        boardRow.command.command === 'arduinoSot.selectBoard' && portRow.command.command === 'arduinoSot.selectPort',
    );
    check(
        'memory: bytes in the tooltip, warning color from 90 %',
        ramRow.tooltip === 'RAM: 156 of 2560 bytes' && ramRow.iconPath.color?.id === 'list.warningForeground',
    );
    check('monitor row has the baud rate button', monitorRow.contextValue === 'monitor');

    const [processorRow] = await provider.getChildren(optionsRow);

    check(
        'board option with the value from arduino.json',
        formatRow(processorRow) === 'Processor=ATmega328P (Old Bootloader)',
        formatRow(processorRow),
    );
    check(
        'click changes exactly this option',
        processorRow.command.command === 'arduinoSot.boardOption' && processorRow.command.arguments.join() === 'cpu',
    );

    state.answers.push('ATmega328P');
    await src('board/boardSelection.js').selectBoardOption(openProject(dir), 'cpu');

    const savedConfiguration = openProject(dir).config.configuration;

    check('option written to arduino.json', savedConfiguration === 'cpu=atmega328', savedConfiguration);

    await provider.getChildren(optionsRow);

    check(
        'board details once per board, without options',
        cliCalls.join() === 'board details -b arduino:avr:nano',
        cliCalls.join(' | '),
    );

    state.activeFile = '';
    removeDir(dir);
    src('views/projectChanges.js').notifyChange();

    const rowsWithoutProject = await provider.getChildren();
    const isEmpty = rowsWithoutProject.length === 0 && state.treeViews['arduinoSot.project'].description === '';

    check('without a project: empty (welcome text), no name', isEmpty);
};

const statusBar = () => {
    const dir = createProjectDir({
        board: 'arduino:avr:leonardo',
        port: 'COM10',
    });
    const statusBar = src('views/statusBar.js');

    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    statusBar.createStatusBar(createContext());

    const { statusItems: items } = state;
    const [, , portItem, compileItem, uploadItem, , usageItem] = items;
    const areVisible = items.length === 7 && items.slice(0, 6).every((item) => item.shown);

    check('status bar visible with a project', areVisible);
    check('status bar shows the port', portItem.text === '$(plug) COM10', portItem.text);
    check(
        'icons: compile verified, upload build',
        compileItem.text === '$(verified)' && uploadItem.text === '$(build)',
    );
    check('memory usage hidden before the first build', !usageItem.shown);

    const activeProject = src('project/projects.js').loadActiveProject();

    src('build/memoryUsage.js').saveUsageFromOutput(activeProject, AVR_SIZE_OUTPUT.replace('(13%)', '(93%)'));
    statusBar.refreshStatusBar();

    check(
        'memory usage shown after a build',
        usageItem.shown && usageItem.text === '$(file-binary) Flash 93%  $(chip) RAM 6%',
        usageItem.text,
    );
    check(
        'memory usage: bytes in the tooltip',
        usageItem.tooltip.includes('RAM: 156 of 2560 bytes'),
        usageItem.tooltip,
    );
    check('memory usage: warning color from 90 %', usageItem.backgroundColor?.id === 'statusBarItem.warningBackground');
    check('keybindings active with a project', state.contextKeys['arduinoSot.hasProject'] === true);

    const getTooltipKey = (item) => {
        return item.tooltip.match(/\((?<key>Ctrl\+Alt\+\w)\)/)?.groups.key.toLowerCase();
    };

    const keybindings = readExtensionJson('package.json').contributes.keybindings;
    const itemsWithKey = items.filter(getTooltipKey);
    const shownKeys = itemsWithKey.map((item) => `${item.command}=${getTooltipKey(item)}`);
    const boundKeys = keybindings.map((keybinding) => `${keybinding.command}=${keybinding.key}`);

    check('tooltips name the keybindings of package.json', shownKeys.join() === boundKeys.join(), shownKeys.join());

    state.activeFile = '';
    removeDir(dir);
    statusBar.refreshStatusBar();

    check('status bar hidden without a project', items.every((item) => !item.shown));
    check('keybindings inactive without a project', state.contextKeys['arduinoSot.hasProject'] === false);
};

const uploadTooltipOfShownProject = async () => {
    const firstDir = createProjectDir({ board: 'ATTinyCore:avr:attinyx5' });
    const secondDir = createProjectDir({ board: 'arduino:avr:uno' });
    const statusBar = src('views/statusBar.js');
    const pendingAnswers = new Map();

    stub(src('board/uploadMethod.js'), 'needsProgrammerForUpload', (project) => {
        return new Promise((resolve) => {
            pendingAnswers.set(project.dir, resolve);
        });
    });

    openProject(firstDir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    statusBar.createStatusBar(createContext());
    openProject(secondDir);
    statusBar.refreshStatusBar();

    pendingAnswers.get(secondDir)(false);
    pendingAnswers.get(firstDir)(true);
    await new Promise((resolve) => setImmediate(resolve));

    const uploadItem = state.statusItems.find((item) => item.command === 'arduinoSot.upload');

    check(
        'upload tooltip belongs to the shown project, a late answer of the one before is dropped',
        !uploadItem.tooltip.includes('Programmer'),
        uploadItem.tooltip,
    );

    removeDir(firstDir);
    removeDir(secondDir);
};

const statusBarLayouts = async () => {
    const dir = createProjectDir({
        board: 'arduino:avr:leonardo',
        port: 'COM10',
    });
    const executedCommands = [];

    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('monitor/monitor.js').initMonitor(createContext().workspaceState);
    src('views/statusBar.js').createStatusBar(createContext());

    const getActiveItems = () => {
        return state.statusItems.filter((item) => !item.isDisposed);
    };

    const fullItems = getActiveItems();
    const hasOwnIdsAndNames = fullItems.every((item) => item.id.startsWith('arduinoSot.') && item.name);

    check('every entry has its own id and name, so it can be hidden with a right click', hasOwnIdsAndNames);

    changeSettings({
        statusBar: 'compact',
        statusBarAlignment: 'right',
    });

    const compactItems = getActiveItems();
    const [summaryItem] = compactItems;
    const compactIds = compactItems.map((item) => item.id).join();
    const isRightAligned = compactItems.every((item) => item.alignment === 2);

    check('settings apply at once, old entries are removed', fullItems.every((item) => item.isDisposed));
    check(
        'compact: board · port, compile, upload',
        compactIds === 'arduinoSot.summary.right,arduinoSot.compile.right,arduinoSot.upload.right',
        compactIds,
    );
    const isSummaryText = summaryItem.text === '$(chip) arduino:avr:leonardo · COM10';
    const hasMonitorState = summaryItem.tooltip.includes('115200 baud · off');

    check('compact: summary text', isSummaryText, summaryItem.text);
    check('compact: monitor state in the tooltip', hasMonitorState, summaryItem.tooltip);
    check('right alignment', isRightAligned);

    const colorId = 'arduinoSot.statusBarForeground';
    const contributedColors = readExtensionJson('package.json').contributes.colors.map((color) => color.id);
    const areColored = compactItems.every((item) => item.color?.id === colorId);

    check('entries in Arduino teal, color contributed in package.json', areColored && contributedColors.includes(colorId));

    changeSettings({ statusBarColor: false });

    const isColorOff = getActiveItems().every((item) => item.color === undefined);

    check('color can be switched off', isColorOff);

    stub(vscode.commands, 'executeCommand', async (command) => {
        executedCommands.push(command);
    });

    state.answers.push('$(plug) Port');
    await src('views/projectMenu.js').showProjectMenu(openProject(dir));

    const executedText = executedCommands.join();

    check('project menu runs the chosen action', executedText === 'arduinoSot.selectPort', executedText);

    removeDir(dir);
};

const statusBarWithoutPort = () => {
    const dir = createProjectDir({ board: 'arduino:avr:leonardo' });
    const statusBar = src('views/statusBar.js');

    openProject(dir);
    src('board/boardData.js').initBoardData(createContext().globalState);
    src('monitor/monitor.js').initMonitor(createContext().workspaceState);
    statusBar.createStatusBar(createContext());

    const [, , portItem] = state.statusItems;
    const isWarning = portItem.color?.id === 'arduinoSot.statusBarWarningForeground';

    check('no port saved: no plug, a request', portItem.text === '$(debug-disconnect) Select port', portItem.text);
    check('no port saved: no warning color', !isWarning, portItem.color);

    changeSettings({ statusBar: 'compact' });

    const summaryItem = state.statusItems.find((item) => !item.isDisposed);
    const isSummaryText = summaryItem.text === '$(chip) arduino:avr:leonardo · $(debug-disconnect) Select port';

    check('compact: same request in the summary', isSummaryText, summaryItem.text);
    const isPortNotSelected = summaryItem.tooltip.includes('Port: not selected');

    check('compact tooltip: port not selected', isPortNotSelected, summaryItem.tooltip);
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

    removeDir(dir);
};

module.exports = [
    ['project view', projectView],
    ['project read once per change', projectReadOncePerChange],
    ['status bar', statusBar],
    ['status bar without a port', statusBarWithoutPort],
    ['upload tooltip after a quick project switch', uploadTooltipOfShownProject],
    ['status bar layouts', statusBarLayouts],
];
