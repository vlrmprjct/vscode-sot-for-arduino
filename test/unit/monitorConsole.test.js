'use strict';

const { state, check, src } = require('../support/toolkit');

const PROMPT = '\x1b[2m› \x1b[0m';
const INPUT_ROW_10 = '\x1b[10;1H\x1b[2K';

const createTestConsole = (lineEnding) => {
    const written = [];
    const sent = [];

    state.monitorLineEnding = lineEnding;

    const monitorConsole = new (src('monitor/monitorConsole.js').MonitorConsole)({
        placeholder: 'Type here',
        write: (text) => {
            written.push(text);
        },
        send: (line) => {
            sent.push(line);
        },
    });

    monitorConsole.start(10);

    const typeKeys = (keys) => {
        for (const key of keys) {
            monitorConsole.typeKeys(key);
        }
    };

    return {
        monitorConsole,
        sent,
        typeKeys,
        getScreenText: () => written.join(''),
    };
};

const typeLine = (keys, lineEnding) => {
    const testConsole = createTestConsole(lineEnding);

    testConsole.typeKeys(keys);

    return testConsole;
};

const inputLine = () => {
    const correctedKeys = [
        's',
        'e',
        'x',
        '\x7f',
        't',
        ' 42',
        '\x1b[A',
        '\r',
    ];
    const keysWithoutEnter = ['a', 'b'];
    const corrected = typeLine(correctedKeys, 'lf');
    const unfinished = typeLine(keysWithoutEnter, 'lf');

    check('nothing is sent before Enter', unfinished.sent.length === 0);
    check(
        'Enter sends the corrected line once',
        corrected.sent.join('|') === 'set 42\n',
        JSON.stringify(corrected.sent),
    );
    check(
        'backspace erases on screen, arrow keys are ignored',
        corrected.getScreenText().includes(`${PROMPT}sex${INPUT_ROW_10}${PROMPT}se${INPUT_ROW_10}${PROMPT}set`),
        JSON.stringify(corrected.getScreenText()),
    );
    const emptyLine = createTestConsole('lf');
    const screenBefore = emptyLine.getScreenText();

    emptyLine.typeKeys(['\x7f']);

    check('backspace on an empty line does nothing', emptyLine.getScreenText() === screenBefore);

    const lineEndings = ['lf', 'crlf', 'cr', 'none'];
    const keysWithEnter = ['x', '\r'];
    const endings = lineEndings.map((lineEnding) => typeLine(keysWithEnter, lineEnding).sent[0]);

    check('line endings from the setting', endings.join('|') === 'x\n|x\r\n|x\r|x', JSON.stringify(endings));

    const pasted = typeLine(['first\rsecond\r'], 'lf');

    check(
        'pasted lines are sent one by one',
        pasted.sent.join('|') === 'first\n|second\n',
        JSON.stringify(pasted.sent),
    );
};

module.exports = [['monitor input line', inputLine]];
