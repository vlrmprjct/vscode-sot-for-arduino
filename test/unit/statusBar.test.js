'use strict';

const { state, stub, check, src, createContext, changeSettings } = require('../support/toolkit');
const { AVR_SIZE_OUTPUT, createProjectDir, openProject } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


// Item ids are "arduinoSot.<name>.<side>"
const findItem = (name) => {
    const shownItems = state.statusItems.filter((item) => !item.isDisposed);

    return shownItems.find((item) => item.id.startsWith(`arduinoSot.${name}.`));
};

// The status bar refreshes without waiting for arduino-cli answers, they come in a later step
const waitForAnswers = () => {
    return new Promise((resolve) => setImmediate(resolve));
};

// The upload tooltip asks arduino-cli for the board, an older answer must not overwrite a newer one
const uploadTooltipOfTheLatestBoard = async () => {
    const dir = createProjectDir({ board: 'ATTinyCore:avr:attinyx5', port: 'COM8' });
    const statusBar = src('views/statusBar.js');
    const slowAnswer = { release: () => { } };

    stub(src('board/uploadMethod.js'), 'needsProgrammerForUpload', async (project) => {
        const isOldBoard = project.config.board === 'ATTinyCore:avr:attinyx5';

        if (isOldBoard) {
            await new Promise((resolve) => {
                slowAnswer.release = resolve;
            });
        }

        return isOldBoard;
    });

    statusBar.createStatusBar(createContext());
    statusBar.refreshStatusBar(openProject(dir));
    await waitForAnswers();

    openProject(dir).update({ board: 'arduino:avr:uno' });
    statusBar.refreshStatusBar(openProject(dir));
    await waitForAnswers();
    slowAnswer.release();
    await waitForAnswers();

    const uploadTooltip = findItem('upload')?.tooltip ?? '';

    check('board changed: tooltip of the new board', uploadTooltip.startsWith('Upload ('), uploadTooltip);
};

const getShownItemNames = () => {
    const shownItems = state.statusItems.filter((item) => !item.isDisposed);

    return shownItems.map((item) => item.id.split('.')[1]).join();
};

const layoutsAndAlignment = () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno', port: 'COM8' });
    const statusBar = src('views/statusBar.js');
    const context = createContext();

    // The summary tooltip of "compact" names the monitor state, read from the workspace like at the start
    src('monitor/monitor.js').initMonitor(context.workspaceState);
    openProject(dir);
    statusBar.createStatusBar(context);

    check(
        'full: project, board, port, compile, upload, monitor, usage',
        getShownItemNames() === 'project,board,port,compile,upload,monitor,usage',
        getShownItemNames(),
    );
    check('project shown: menu keys on', state.contextKeys['arduinoSot.hasProject'] === true);

    changeSettings({ statusBar: 'compact' });

    check('compact: summary, compile, upload', getShownItemNames() === 'summary,compile,upload', getShownItemNames());
    const summaryText = findItem('summary').text;

    check('compact: board and port in one entry', summaryText.includes(' · COM8'), summaryText);

    changeSettings({ statusBarAlignment: 'right' });

    const summaryItem = findItem('summary');
    const isRightSide = summaryItem.id.endsWith('.right') && summaryItem.alignment === vscode.StatusBarAlignment.Right;

    check('right: new items on the right side, the side is part of the id', isRightSide, summaryItem.id);

    changeSettings({ statusBarColor: false });

    check('without color: the theme color of the status bar', findItem('summary').color === undefined);
};

const missingPortAndNoProject = () => {
    const dir = createProjectDir({ board: 'arduino:avr:uno', port: 'COM8' });
    const statusBar = src('views/statusBar.js');

    stub(src('board/portWatcher.js'), 'isPortMissing', (port) => port === 'COM8');
    openProject(dir);
    statusBar.createStatusBar(createContext());

    const portItem = findItem('port');

    const portColorId = portItem.color?.id;

    check('missing port: warning color', portColorId === 'arduinoSot.statusBarWarningForeground', portColorId);
    check('missing port: tooltip says so', portItem.tooltip === 'COM8 is not connected', portItem.tooltip);
    check('missing port: no plug icon', portItem.text.startsWith('$(debug-disconnect)'), portItem.text);

    statusBar.refreshStatusBar(null);

    const shownItems = state.statusItems.filter((item) => !item.isDisposed && item.shown);

    check('no project: status bar hidden', shownItems.length === 0, shownItems.length);
    check('no project: menu keys off', state.contextKeys['arduinoSot.hasProject'] === false);
};

const memoryUsageItem = () => {
    const dir = createProjectDir({ board: 'arduino:avr:leonardo', port: 'COM8' });
    const statusBar = src('views/statusBar.js');
    const memoryUsage = src('build/memoryUsage.js');
    const criticalOutput = AVR_SIZE_OUTPUT.replace('(13%)', '(93%)');

    openProject(dir);
    statusBar.createStatusBar(createContext());

    check('before the first build: no usage entry', !findItem('usage').shown);

    memoryUsage.saveUsageFromOutput(openProject(dir), AVR_SIZE_OUTPUT);
    statusBar.refreshStatusBar(openProject(dir));

    const usageItem = findItem('usage');

    check('after a build: flash and RAM in percent', /13%.*6%/.test(usageItem.text), usageItem.text);
    check('below 90 %: no warning', usageItem.backgroundColor === undefined);

    memoryUsage.saveUsageFromOutput(openProject(dir), criticalOutput);
    statusBar.refreshStatusBar(openProject(dir));

    const warningId = findItem('usage').backgroundColor?.id;

    check('from 90 %: warning background', warningId === 'statusBarItem.warningBackground', warningId);
};

module.exports = [
    ['layouts and alignment', layoutsAndAlignment],
    ['missing port and no project', missingPortAndNoProject],
    ['memory usage', memoryUsageItem],
    ['upload tooltip of the latest board', uploadTooltipOfTheLatestBoard],
];
