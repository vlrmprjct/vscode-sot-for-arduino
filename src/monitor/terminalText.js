'use strict';


// A terminal needs \r\n, a bare \n only moves down without returning to the start of the line
const formatTerminalLines = (text) => {
    return text.replace(/\r?\n/g, '\r\n');
};

const formatDim = (text) => {
    return `\x1b[2m${text}\x1b[0m`;
};

const formatRed = (text) => {
    return `\x1b[31m${text}\x1b[0m`;
};

module.exports = {
    formatTerminalLines,
    formatDim,
    formatRed,
};
