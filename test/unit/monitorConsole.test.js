'use strict';

const { state, check, src } = require('../support/toolkit');

const PROMPT = '\x1b[2m› \x1b[0m';
const DIMMED_PROMPT_START = '\x1b[2m› ';
const INPUT_ROW_10 = '\x1b[10;1H\x1b[2K';
const EMPTY_INPUT = `${PROMPT}\x1b[2mType here\x1b[0m\x1b[3G`;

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
    const keysWithoutEnter = [
        'a',
        'b',
    ];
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

    const lineEndings = [
        'lf',
        'crlf',
        'cr',
        'none',
    ];
    const keysWithEnter = [
        'x',
        '\r',
    ];
    const endings = lineEndings.map((lineEnding) => typeLine(keysWithEnter, lineEnding).sent[0]);

    check('line endings from the setting', endings.join('|') === 'x\n|x\r\n|x\r|x', JSON.stringify(endings));

    const pasted = typeLine(['first\rsecond\r'], 'lf');

    check(
        'pasted lines are sent one by one',
        pasted.sent.join('|') === 'first\n|second\n',
        JSON.stringify(pasted.sent),
    );
};

const fixedInputRow = () => {
    const testConsole = createTestConsole('lf');
    const { monitorConsole } = testConsole;
    const inputRowWithAb = `${INPUT_ROW_10}${PROMPT}ab`;

    check(
        'start: rows 1 to 9 scroll, row 10 shows the prompt with the placeholder, cursor after the prompt',
        testConsole.getScreenText() === `\x1b[1;9r\x1b7${INPUT_ROW_10}${EMPTY_INPUT}`,
        JSON.stringify(testConsole.getScreenText()),
    );

    testConsole.typeKeys(['x']);

    check('placeholder disappears with the first character', testConsole.getScreenText().endsWith(`${PROMPT}x`));

    testConsole.typeKeys(['\x7f']);

    check('placeholder comes back on an empty line', testConsole.getScreenText().endsWith(EMPTY_INPUT));

    testConsole.typeKeys([
        'a',
        'b',
    ]);
    monitorConsole.showOutput('temp 21 C\r\n');

    check(
        'board output goes to the output position above, the input stays in the last row',
        testConsole.getScreenText().endsWith(`\x1b8temp 21 C\r\n\x1b7${inputRowWithAb}`),
        JSON.stringify(testConsole.getScreenText()),
    );

    monitorConsole.showOutput('hum');
    testConsole.typeKeys(['\r']);

    const sentLineInHistory = `\x1b8\r\n${DIMMED_PROMPT_START}ab\x1b[0m\r\n\x1b7${INPUT_ROW_10}${EMPTY_INPUT}`;

    check(
        'after Enter: sent line in the history, on its own line after an open board line',
        testConsole.getScreenText().endsWith(sentLineInHistory),
        JSON.stringify(testConsole.getScreenText()),
    );

    monitorConsole.resize(20);

    check(
        'resize: old input row cleared, scroll region and input row follow the new size',
        testConsole.getScreenText().endsWith(`${INPUT_ROW_10}\x1b[1;19r\x1b8\x1b7\x1b[20;1H\x1b[2K${EMPTY_INPUT}`),
        JSON.stringify(testConsole.getScreenText()),
    );

    monitorConsole.stop();

    check(
        'stop: input row cleared, whole terminal scrolls again',
        testConsole.getScreenText().endsWith('\x1b[20;1H\x1b[2K\x1b[r\x1b8'),
        JSON.stringify(testConsole.getScreenText()),
    );
};

module.exports = [
    ['monitor input line', inputLine],
    ['monitor fixed input row', fixedInputRow],
];
