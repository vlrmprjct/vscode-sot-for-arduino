'use strict';

const cliLock = require('./cliLock');
const portWatcher = require('../board/portWatcher');


// Installations change the files arduino-cli reads: no other task and no port watcher meanwhile
const runInstallation = (title, task) => {
    return cliLock.runExclusively(title, () => portWatcher.runPaused(task));
};

module.exports = {
    runInstallation,
};
