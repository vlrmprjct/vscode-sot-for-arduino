'use strict';

const MAX_LINE_LENGTH = 70;


// On Windows arduino-cli extracts very slowly (MiniCore, 9,400 files: ~5 min) without any output of its own
class ProgressMessage {
    constructor(progress) {
        this.progress = progress;
        this.startTime = Date.now();
        this.lastLine = '';
    }

    rememberLastLine = (text) => {
        this.lastLine = shortenLine(getLastLine(text)) || this.lastLine;
    };

    report = () => {
        const elapsedTime = `(${formatElapsedTime(Date.now() - this.startTime)})`;
        const messageParts = [
            this.lastLine,
            elapsedTime,
        ];
        const message = messageParts.filter(Boolean).join(' ');

        this.progress.report({ message });
    };
}

const formatElapsedTime = (milliseconds) => {
    const totalSeconds = Math.round(milliseconds / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, '0');

    return `${minutes}:${seconds}`;
};

const getLastLine = (text) => {
    const lines = text.trim().split(/\r?\n/);

    return lines.pop().trim();
};

const shortenLine = (line) => {
    if (line.length <= MAX_LINE_LENGTH) {
        return line;
    }

    return `${line.slice(0, MAX_LINE_LENGTH - 3)}…`;
};

module.exports = {
    ProgressMessage,
};
