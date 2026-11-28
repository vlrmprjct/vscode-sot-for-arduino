'use strict';

const { getSetting } = require('../common/settings');
const { formatDim } = require('./terminalText');

const LINE_ENDINGS = {
    lf: '\n',
    crlf: '\r\n',
    cr: '\r',
    none: '',
};
const ENTER = '\r';
const BACKSPACE_KEYS = [
    '\x7f',
    '\b',
];
const ESCAPE = '\x1b';
const PROMPT = '› ';
const CURSOR_AFTER_PROMPT = `\x1b[${PROMPT.length + 1}G`;
const DEFAULT_ROWS = 24;

const SAVE_CURSOR = '\x1b7';
const RESTORE_CURSOR = '\x1b8';
const CLEAR_LINE = '\x1b[2K';
const RESET_SCROLL_REGION = '\x1b[r';


class MonitorConsole {
    constructor({ write, send, placeholder }) {
        this.write = write;
        this.send = send;
        this.placeholder = placeholder;
        this.rows = DEFAULT_ROWS;
        this.inputLine = '';
        this.isOutputLineOpen = false;
    }

    start = (rows) => {
        this.rows = rows ?? DEFAULT_ROWS;
        this.write(formatScrollRegion(this.rows) + SAVE_CURSOR);
        this.drawInputLine();
    };

    resize = (rows) => {
        const clearOldInputRow = formatCursorRow(this.rows) + CLEAR_LINE;

        this.rows = rows;
        this.write(clearOldInputRow + formatScrollRegion(this.rows) + RESTORE_CURSOR + SAVE_CURSOR);
        this.drawInputLine();
    };

    stop = () => {
        this.write(formatCursorRow(this.rows) + CLEAR_LINE + RESET_SCROLL_REGION + RESTORE_CURSOR);
    };

    showOutput = (text) => {
        this.write(RESTORE_CURSOR + text + SAVE_CURSOR);
        this.rememberOpenOutputLine(text);
        this.drawInputLine();
    };

    typeKeys = (input) => {
        if (input.startsWith(ESCAPE)) {
            return;
        }

        for (const character of input) {
            this.typeKey(character);
        }
    };

    typeKey(character) {
        if (character === ENTER) {
            this.sendLine();
            return;
        }

        if (BACKSPACE_KEYS.includes(character)) {
            this.eraseLastCharacter();
            return;
        }

        this.appendCharacter(character);
    }

    appendCharacter(character) {
        const isControlCharacter = character < ' ';

        if (isControlCharacter) {
            return;
        }

        this.inputLine += character;
        this.drawInputLine();
    }

    eraseLastCharacter() {
        if (!this.inputLine) {
            return;
        }

        this.inputLine = this.inputLine.slice(0, -1);
        this.drawInputLine();
    }

    sendLine() {
        const { inputLine: sentLine } = this;

        this.send(sentLine + getLineEnding());
        this.inputLine = '';

        if (!sentLine) {
            return;
        }

        const lineBreakBefore = this.isOutputLineOpen ? '\r\n' : '';

        this.showOutput(`${lineBreakBefore}${formatDim(PROMPT + sentLine)}\r\n`);
    }

    rememberOpenOutputLine(text) {
        if (!text) {
            return;
        }

        const textAfterLastLineBreak = text.slice(text.lastIndexOf('\n') + 1);

        this.isOutputLineOpen = textAfterLastLineBreak !== '';
    }

    drawInputLine() {
        const inputRow = formatCursorRow(this.rows) + CLEAR_LINE + formatDim(PROMPT);

        if (this.inputLine) {
            this.write(inputRow + this.inputLine);
            return;
        }

        this.write(inputRow + formatDim(this.placeholder) + CURSOR_AFTER_PROMPT);
    }
}

const getLineEnding = () => {
    const lineEndingName = getSetting('monitorLineEnding');

    return LINE_ENDINGS[lineEndingName] ?? LINE_ENDINGS.lf;
};

const formatScrollRegion = (rows) => {
    return `\x1b[1;${rows - 1}r`;
};

const formatCursorRow = (row) => {
    return `\x1b[${row};1H`;
};

module.exports = {
    MonitorConsole,
};
