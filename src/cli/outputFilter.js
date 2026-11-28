'use strict';


// arduino-cli sends its output in pieces that can end in the middle of a line
class OutputFilter {
    constructor(showLine) {
        this.showLine = showLine;
        this.incompleteLine = '';
    }

    filterText = (text) => {
        if (!this.showLine) {
            return text;
        }

        const lines = (this.incompleteLine + text).split('\n');

        this.incompleteLine = lines.pop();

        const shownLines = lines.filter(this.showLine);

        return shownLines.map((line) => `${line}\n`).join('');
    };

    flush = () => {
        const { incompleteLine: lastLine } = this;
        const isShown = Boolean(this.showLine) && this.showLine(lastLine);

        this.incompleteLine = '';

        return isShown ? lastLine : '';
    };
}

module.exports = {
    OutputFilter,
};
