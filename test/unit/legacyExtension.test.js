'use strict';

const { state, check, src, createContext } = require('../support/toolkit');


const warnAtStart = (globalState) => {
    return src('setup/legacyExtension.js').warnAboutLegacyExtension(globalState);
};

const findUninstallCalls = () => {
    return state.executedCommands.filter(({ command }) => command === 'workbench.extensions.uninstallExtension');
};


const noWarningWithoutLegacyExtension = async () => {
    const { globalState } = createContext();

    await warnAtStart(globalState);

    check('former extension not enabled: no warning', state.said.length === 0, state.said.join(' | '));
};

const warnOnlyOnce = async () => {
    const { LEGACY_EXTENSION_ID } = src('setup/legacyExtension.js');
    const { globalState } = createContext();

    state.enabledExtensions.push(LEGACY_EXTENSION_ID);
    state.answers.push('Uninstall');
    await warnAtStart(globalState);

    const [uninstallCall] = findUninstallCalls();

    check('former extension enabled: warning at the first start', state.said.length === 1, state.said.join(' | '));
    check('"Uninstall" uninstalls the former extension', uninstallCall?.args.includes(LEGACY_EXTENSION_ID));

    state.said.length = 0;
    await warnAtStart(globalState);

    check('next start: no second warning', state.said.length === 0, state.said.join(' | '));
};

const closedWarningStaysClosed = async () => {
    const { LEGACY_EXTENSION_ID } = src('setup/legacyExtension.js');
    const { globalState } = createContext();

    state.enabledExtensions.push(LEGACY_EXTENSION_ID);
    state.answers.push(undefined);
    await warnAtStart(globalState);

    state.said.length = 0;
    await warnAtStart(globalState);

    check('warning closed: nothing uninstalled', findUninstallCalls().length === 0);
    check('warning closed: not shown again', state.said.length === 0, state.said.join(' | '));
};

module.exports = [
    ['no warning without the former extension', noWarningWithoutLegacyExtension],
    ['warning about the former extension only once', warnOnlyOnce],
    ['closed warning stays closed', closedWarningStaysClosed],
];
