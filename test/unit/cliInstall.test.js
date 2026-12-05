'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const util = require('util');
const { state, stub, check, src, restartExtension } = require('../support/toolkit');
const { createTempDir } =require('../support/helpers');

const WINDOWS_DIR = process.env.SystemRoot || 'C:\\Windows';
const TAR_PATH = process.platform === 'win32' ? path.join(WINDOWS_DIR, 'System32', 'tar.exe') : 'tar';


// tar recognizes the format by the content, so a tar archive also works under the name of the zip download
const createCliArchive = (cliExeName, content) => {
    const sourceDir = createTempDir('sot-cli-src-');
    const archiveFile = path.join(sourceDir, 'archive.tar');
    const tarArgs = ['-cf', archiveFile, '-C', sourceDir, cliExeName];

    fs.writeFileSync(path.join(sourceDir, cliExeName), content);
    childProcess.execFileSync(TAR_PATH, tarArgs, { windowsHide: true });

    return fs.readFileSync(archiveFile);
};

const installReplacesTheCli = async () => {
    state.root = createTempDir('sot-root-');

    const cli = src('cli/cli.js');
    const cliDownload = src('setup/cliDownload.js');
    const dirs = cli.getDirs();
    const cliTextsBeforeWait = [];
    const downloadsDuringInstall = [];

    fs.mkdirSync(path.dirname(dirs.cli), { recursive: true });
    fs.mkdirSync(dirs.downloads, { recursive: true });
    fs.writeFileSync(dirs.cli, 'old cli');

    stub(cli, 'runJson', async () => {
        return { VersionString: '1.0.0' };
    });
    stub(cli, 'waitForQueries', async () => {
        cliTextsBeforeWait.push(fs.readFileSync(dirs.cli, 'utf8'));
        downloadsDuringInstall.push(...fs.readdirSync(dirs.downloads));
    });
    stub(cliDownload, 'downloadArchive', async (version) => {
        return {
            archiveName: cliDownload.getArchiveName(version),
            content: createCliArchive(cli.CLI_EXE_NAME, 'new cli'),
        };
    });

    const cliInstaller = src('setup/cliInstaller.js');

    await cliInstaller.installTestedCli();

    const leftovers = fs.readdirSync(dirs.downloads);

    check('running queries end before the exe is replaced', cliTextsBeforeWait.join() === 'old cli');
    check('new arduino-cli from the archive in place', fs.readFileSync(dirs.cli, 'utf8') === 'new cli');
    check('archive and extracted files removed', leftovers.length === 0, leftovers.join());

    // A second download at the same time would use the same archive file and delete it under the first one
    const isOwnFolderOnly = downloadsDuringInstall.length === 1 && downloadsDuringInstall[0].startsWith('cli-');

    check('archive in a folder of its own download', isOwnFolderOnly, downloadsDuringInstall.join());

    stub(fs, 'copyFileSync', (sourceFile, targetFile) => {
        fs.writeFileSync(targetFile, 'ne');
        throw Object.assign(new Error('ENOSPC: no space left on device, copyfile'), { code: 'ENOSPC' });
    });
    await cliInstaller.installTestedCli().catch(() => { });

    const cliDirFiles = fs.readdirSync(path.dirname(dirs.cli));
    const cliText = fs.readFileSync(dirs.cli, 'utf8');

    check('copy breaks off: the old arduino-cli stays whole', cliText === 'new cli', cliText);
    check('copy breaks off: no copy left beside it', cliDirFiles.join() === cli.CLI_EXE_NAME, cliDirFiles.join());
};

const queriesAreTracked = async () => {
    const finishedQueries = [];

    stub(childProcess, 'execFile', (file, args, options, callback) => {
        setTimeout(() => {
            finishedQueries.push(args[0]);
            callback(null, { stdout: '{}' });
        }, 50);
    });
    // cli.js keeps the execFile it found when loaded, the test runner loads it before the test
    restartExtension();

    const cli = src('cli/cli.js');
    const runningQuery = cli.runJson(['board']);

    await cli.waitForQueries();

    check('waiting for queries: returns once the running query is done', finishedQueries.join() === 'board');

    await runningQuery;
};

const createHangingExecFile = (stops) => {
    const pendingQueries = [];
    const stopQueries = (stop) => {
        stops.push(stop);
        pendingQueries.forEach((rejectQuery) => rejectQuery(new Error('stopped')));
    };
    const hangingExecFile = (file, args) => {
        stopQueries(`${file} ${args.join(' ')}`);
    };

    hangingExecFile[util.promisify.custom] = () => {
        const query = new Promise((resolve, reject) => {
            pendingQueries.push(reject);
        });

        query.child = {
            pid: 4242,
            kill: () => stopQueries('kill'),
        };
        return query;
    };

    return hangingExecFile;
};

const queryTimeLimit = async () => {
    const stops = [];
    const timers = [];
    const expectedStop = process.platform === 'win32' ? 'taskkill /PID 4242 /T /F' : 'kill';

    stub(childProcess, 'execFile', createHangingExecFile(stops));
    stub(global, 'setTimeout', (callback) => {
        timers.push(callback);
        return {};
    });
    restartExtension();

    const boardListArgs = ['board', 'list'];
    const query = src('cli/cli.js').runCommand(boardListArgs).catch((timeoutError) => timeoutError);

    timers.forEach((callback) => callback());

    const error = await query;

    check('query over the time limit: stopped together with its tools', stops.join() === expectedStop, stops.join());
    check('query over the time limit: fails', error instanceof Error, error);
};

module.exports = [
    ['arduino-cli install replaces the exe', installReplacesTheCli],
    ['arduino-cli queries are tracked', queriesAreTracked],
    ['arduino-cli query time limit', queryTimeLimit],
];
