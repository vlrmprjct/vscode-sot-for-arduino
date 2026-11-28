'use strict';

const vscode = require('vscode');

const SECTION = 'arduinoSot';


const getSetting = (key) => {
    return vscode.workspace.getConfiguration(SECTION).get(key);
};

const saveUserSetting = (key, value) => {
    return vscode.workspace.getConfiguration(SECTION).update(key, value, vscode.ConfigurationTarget.Global);
};

const isSettingChanged = (change, ...keys) => {
    return keys.some((key) => change.affectsConfiguration(`${SECTION}.${key}`));
};

module.exports = {
    getSetting,
    saveUserSetting,
    isSettingChanged,
};
