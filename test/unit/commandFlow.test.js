'use strict';

const { state, check } = require('../support/toolkit');
const { runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');


const unansweredNotificationWaits = async () => {
    const notification = vscode.window.showInformationMessage('Install?', 'Install');
    const isAnswered = await Promise.race([
        notification.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 50)),
    ]);
    const modalAnswer = await vscode.window.showInformationMessage('Install?', { modal: true }, 'Install');

    check('test stand-in: a notification without answer stays open, as one the user ignores', !isAnswered);
    check('test stand-in: a modal dialog gets its first button', modalAnswer === 'Install', modalAnswer);
};

const errorsBecomeMessages = async () => {
    await runAsCommand(() => {
        throw new Error('boom');
    });

    check(
        'error: exactly one message with the text',
        state.said.join() === 'ERROR Arduino: boom',
        state.said.join(' | '),
    );
};

module.exports = [
    ['unanswered notification waits', unansweredNotificationWaits],
    ['errors become messages', errorsBecomeMessages],
];
