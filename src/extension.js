'use strict';

const vscode = require('vscode');
const cli = require('./cli/cli');
const sotSetup = require('./setup/sotSetup');
const sotTools = require('./setup/sotTools');
const legacyExtension = require('./setup/legacyExtension');
const arduinoIde = require('./ide/arduinoIde');
const arduinoImport = require('./ide/arduinoImport');
const arduinoIdeLink = require('./ide/arduinoIdeLink');
const projects = require('./project/projects');
const newSketch = require('./project/newSketch');
const arduinoWorkspace = require('./project/arduinoWorkspace');
const boardData = require('./board/boardData');
const boardSelection = require('./board/boardSelection');
const portSelection = require('./board/portSelection');
const portWatcher = require('./board/portWatcher');
const monitor = require('./monitor/monitor');
const statusBar = require('./views/statusBar');
const projectView = require('./views/projectView');
const projectMenu = require('./views/projectMenu');
const projectChanges = require('./views/projectChanges');
const problems = require('./build/problems');
const memoryUsage = require('./build/memoryUsage');
const packageViews = require('./packages/packageViews');
const { selectAndInstallCli } = require('./setup/cliInstaller');
const { build, burnBootloader } = require('./build/build');
const { createCommandHandler, showErrorUnlessCancelled } = require('./common/commandFlow');
const { isSettingChanged } = require('./common/settings');

const CHANGES_PROJECT = { changesProject: true };
const CHANGES_BOARD_SETTINGS = {
    changesProject: true,
    needsBoard: true,
};


const activate = (context) => {
    projects.initProjects(context.workspaceState);
    monitor.initMonitor(context.workspaceState);
    boardData.initBoardData(context.globalState);
    memoryUsage.loadSavedUsage(context.globalState);

    arduinoWorkspace.watchArduinoWorkspace(context);
    projectChanges.watchForChanges(context);
    statusBar.createStatusBar(context);
    projectView.register(context);
    packageViews.registerPackageViews(context, reloadBoardNames);

    registerCommands(context);
    registerListeners(context);
    arduinoIde.updateIdeMenus();
    legacyExtension.warnAboutLegacyExtension(context.globalState).catch(showErrorUnlessCancelled);
};

const deactivate = () => {
    monitor.closeMonitor();
};


const registerCommands = (context) => {
    for (const [name, commandFunction] of Object.entries(getCommands())) {
        const commandHandler = createCommandHandler(commandFunction, projectChanges.notifyChange);

        context.subscriptions.push(vscode.commands.registerCommand(`arduinoSot.${name}`, commandHandler));
    }
};

const getCommands = () => {
    return {
        compile: withProject(compile, { needsBoard: true }),
        upload: withProject(upload, { needsBoard: true }),
        uploadProgrammer: withProject(uploadWithProgrammer, { needsBoard: true }),
        burnBootloader: withProject(burnBootloader, { needsBoard: true }),
        monitor: withProject(monitor.toggleMonitor),
        baudrate: withProject(monitor.selectBaudrate, CHANGES_PROJECT),
        selectBoard: withProject(boardSelection.selectBoard, CHANGES_PROJECT),
        selectPort: withProject(portSelection.selectPort, CHANGES_PROJECT),
        boardOptions: withProject(boardSelection.selectBoardOptions, CHANGES_BOARD_SETTINGS),
        boardOption: withProject(boardSelection.selectBoardOption, CHANGES_BOARD_SETTINGS),
        selectProgrammer: withProject(boardSelection.selectProgrammer, CHANGES_BOARD_SETTINGS),
        projectMenu: withProject(projectMenu.showProjectMenu, CHANGES_PROJECT),
        newSketch: withSetup(newSketch.createNewSketch),
        initProject: withSetup(boardSelection.setUpProject),
        boardManager: showBoardManager,
        libraryManager: showLibraryManager,
        terminal: openCliTerminal,
        addBoardUrl: withSetup(sotTools.addBoardUrl),
        reloadBoardData: withSetup(boardData.reloadBoardData),
        editConfig: withSetup(sotTools.editCliConfig),
        cleanDownloads: withSetup(sotTools.cleanDownloadCache),
        linkArduinoIde: withSetup(arduinoIdeLink.linkArduinoIde),
        updateCli: withSetup(selectAndInstallCli),
        setRoot: sotSetup.selectRoot,
        importBoardPackages: withSetup(arduinoImport.importBoardPackages),
        importLibraries: withSetup(arduinoImport.importLibraries),
        installBasics: withSetup(sotSetup.installBasicPackages),
    };
};

const registerListeners = (context) => {
    context.subscriptions.push(
        cli.output,
        // The monitor process ends with the extension, otherwise the port stays busy after a reload
        { dispose: monitor.closeMonitor },
        { dispose: problems.disposeProblems },
        { dispose: portWatcher.stop },
        vscode.window.onDidCloseTerminal(monitor.forgetClosedTerminal),
        vscode.workspace.onDidChangeConfiguration(applyConfigurationChange),
        sotSetup.onDidSetup(reloadBoardNames),
        sotSetup.onDidSetup(projectChanges.updatePortWatcher),
    );
};


const withSetup = (commandFunction) => {
    return async (...args) => {
        await sotSetup.ensureSetup();

        return commandFunction(...args);
    };
};

const withProject = (commandFunction, { needsBoard = false, changesProject = false } = {}) => {
    return async (...args) => {
        const project = await requireProject({ changesProject });

        await sotSetup.ensureSetup();

        const isBoardMissing = needsBoard && !project.config.board;

        if (!isBoardMissing) {
            return commandFunction(project, ...args);
        }

        // The board is chosen for the project to change, then the command goes on with it
        const boardProject = await requireProject(CHANGES_PROJECT);

        await boardSelection.selectBoard(boardProject);

        return commandFunction(boardProject, ...args);
    };
};

const requireProject = (options) => {
    return projects.requireActiveProject(withSetup(boardSelection.setUpProject), options);
};

const compile = (project) => {
    return build(project);
};

const upload = (project) => {
    return build(project, { upload: true });
};

const uploadWithProgrammer = (project) => {
    return build(project, {
        upload: true,
        programmer: true,
    });
};

const showBoardManager = () => {
    return vscode.commands.executeCommand('arduinoSot.boards.focus');
};

const showLibraryManager = () => {
    return vscode.commands.executeCommand('arduinoSot.libraries.focus');
};

const openCliTerminal = () => {
    const project = projects.loadActiveProject();

    sotTools.openCliTerminal(project?.dir);
};

const applyConfigurationChange = (change) => {
    if (isSettingChanged(change, 'root')) {
        reloadBoardNames();
        portWatcher.stop();
        projectChanges.updatePortWatcher();
        arduinoIde.updateIdeMenus();
    }

    if (isSettingChanged(change, 'monitorTimestamp')) {
        monitor.restartMonitor();
    }
};

const reloadBoardNames = () => {
    return boardData.loadBoardNames({ forceReload: true });
};

module.exports = {
    activate,
    deactivate,
};
