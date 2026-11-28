'use strict';

// Same modifiers as the keybindings in package.json: Ctrl+Alt, on macOS Option+Command
const KEY_MODIFIERS = process.platform === 'darwin' ? '⌥⌘' : 'Ctrl+Alt+';


const formatKeyHint = (key) => {
    return `${KEY_MODIFIERS}${key}`;
};

module.exports = {
    formatKeyHint,
};
