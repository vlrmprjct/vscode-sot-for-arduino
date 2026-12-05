'use strict';

const { state, stub, check, src, createContext } = require('../support/toolkit');
const { createProjectDir, openProject } = require('../support/helpers');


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

module.exports = [
    ['upload tooltip of the latest board', uploadTooltipOfTheLatestBoard],
];
