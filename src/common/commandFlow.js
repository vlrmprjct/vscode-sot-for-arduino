'use strict';

const vscode = require('vscode');

const { l10n } = vscode;

// A failure whose reason the open output already shows (compiler, avrdude): a message saying "see output"
// would only stay until it is closed, the command ends without one
class ShownInOutputError extends Error { }


const createCommandHandler = (commandFunction, runAfterwards = () => { }) => {
    return async (...args) => {
        try {
            return await commandFunction(...args);
        } catch (error) {
            showErrorUnlessCancelled(error);
        } finally {
            runAfterwards();
        }
    };
};

const showErrorUnlessCancelled = (error) => {
    const isCancelled = error instanceof vscode.CancellationError;
    const isShownInOutput = error instanceof ShownInOutputError;

    if (!isCancelled && !isShownInOutput) {
        vscode.window.showErrorMessage(l10n.t('Arduino: {0}', error.message));
    }
};

const cancelCommand = () => {
    throw new vscode.CancellationError();
};

const requireAnswer = (answer) => {
    const isAnswered = answer !== undefined && answer !== null;

    if (!isAnswered) {
        cancelCommand();
    }

    return answer;
};

const requireSuccess = (isSuccessful, action) => {
    if (!isSuccessful) {
        throw new Error(l10n.t('{0} failed, see output.', action));
    }
};

const showNotificationProgress = (title, task, { isCancellable = false } = {}) => {
    const progressOptions = {
        location: vscode.ProgressLocation.Notification,
        title,
        cancellable: isCancellable,
    };

    return vscode.window.withProgress(progressOptions, task);
};

const confirmOrCancel = async (message, detail, button) => {
    const dialogOptions = {
        modal: true,
        detail,
    };
    const answer = await vscode.window.showWarningMessage(message, dialogOptions, button);

    if (answer !== button) {
        cancelCommand();
    }
};

module.exports = {
    ShownInOutputError,
    showErrorUnlessCancelled,
    createCommandHandler,
    cancelCommand,
    requireAnswer,
    requireSuccess,
    showNotificationProgress,
    confirmOrCancel,
};
