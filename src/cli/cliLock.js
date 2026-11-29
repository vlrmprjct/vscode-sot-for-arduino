'use strict';

const vscode = require('vscode');
const { showNotificationProgress } = require('../common/commandFlow');

const { l10n } = vscode;

let runningTask = null;


// Builds and installations write into the same folders, two at once can break both.
const runExclusively = async (taskName, task) => {
    await showBackgroundWait();

    if (runningTask) {
        throw new Error(l10n.t('arduino-cli is still busy with "{0}". Please wait until it is done.', runningTask.name));
    }

    return startTask(taskName, task, { isBackground: false });
};

const showBackgroundWait = async () => {
    if (!isBackgroundTaskRunning()) {
        return;
    }

    const title = l10n.t('Waiting for the catalog update of {0} …', runningTask.name);

    await showNotificationProgress(title, () => waitForBackgroundTask());
};

// arduino-cli fails to read a catalog while the background task rewrites it
const waitForBackgroundTask = async () => {
    while (isBackgroundTaskRunning()) {
        await Promise.allSettled([runningTask.finished]);
    }
};

const isBackgroundTaskRunning = () => {
    return Boolean(runningTask?.isBackground);
};

const runInBackground = (taskName, task) => {
    if (runningTask) {
        return Promise.resolve();
    }

    return startTask(taskName, task, { isBackground: true });
};

const startTask = (taskName, task, { isBackground }) => {
    const finished = runAndRelease(task);

    runningTask = {
        name: taskName,
        isBackground,
        finished,
    };

    return finished;
};

const runAndRelease = async (task) => {
    try {
        return await Promise.resolve().then(task);
    } finally {
        runningTask = null;
    }
};

module.exports = {
    runExclusively,
    runInBackground,
    waitForBackgroundTask,
    isBackgroundTaskRunning,
};
