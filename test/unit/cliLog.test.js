'use strict';

const { state, stub, check, src } = require('../support/toolkit');
const { createTempDir, removeDir } = require('../support/helpers');


const queryIsLogged = async () => {
    const dir = createTempDir('sot-log-');
    const logLines = [];

    state.root = dir;
    stub(src('cli/cliLog.js').log, 'debug', (line) => logLines.push(line));

    const args = [
        'board',
        'list',
    ];

    await src('cli/cli.js').runJson(args).catch(() => { });

    const [logLine] = logLines;
    const expectedLine = /^arduino-cli board list --format json → failed after \d+\.\d s$/;

    check('failed query: logged with command and duration', expectedLine.test(logLine), logLine);

    removeDir(dir);
};

const failedBuildIsLogged = async () => {
    const logLines = [];

    stub(src('cli/cliLog.js').log, 'debug', (line) => logLines.push(line));

    await src('cli/cliLog.js').logRun(['compile'], Promise.resolve(false));
    await src('cli/cliLog.js').logRun(['upload'], Promise.resolve(true));

    const [compileLine, uploadLine] = logLines;

    check('build: failure logged', compileLine?.startsWith('arduino-cli compile → failed after'), compileLine);
    check('build: success logged with duration', uploadLine === 'arduino-cli upload → 0.0 s', uploadLine);
};

module.exports = [
    ['every arduino-cli query is logged', queryIsLogged],
    ['a failed build is logged as failed', failedBuildIsLogged],
];
