'use strict';

// The VS Code stand-in has to be loaded before the first module of the extension
require('./support/vscodeMock');

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    state,
    check,
    stub,
    src,
    resetState,
    restoreStubs,
    restartExtension,
    getFailureCount,
    getCheckCount,
} = require('./support/toolkit');
const { createTempDir, removeTempDirs } = require('./support/helpers');
const { guardWrites } = require('./support/writeGuard');

const UNIT_DIR = path.join(__dirname, 'unit');
// Besides the temp folder only the SoT folder the integration tests were given on purpose (ARDUINO_SOT)
const WRITABLE_DIRS = [
    os.tmpdir(),
    ...(process.env.ARDUINO_SOT ? [process.env.ARDUINO_SOT] : []),
];
const TEST_TIME_LIMIT_MILLISECONDS = 3 * 60 * 1000;

const SUITES = {
    unit: () => findTestFiles(UNIT_DIR),
    cli: () => [
        path.join(__dirname, 'integration', 'cli.test.js'),
        path.join(__dirname, 'integration', 'portWatcher.test.js'),
    ],
    projects: () => [path.join(__dirname, 'integration', 'projects.test.js')],
    firststart: () => [path.join(__dirname, 'integration', 'firststart.test.js')],
};

const DEFAULT_SUITES = [
    'unit',
    'cli',
];


const main = async () => {
    for (const suiteName of getWantedSuites()) {
        await runSuite(suiteName);
    }

    const failureCount = getFailureCount();

    console.log(failureCount > 0 ? `\n${failureCount} FAILED` : '\nALL OK');
    process.exit(failureCount > 0 ? 1 : 0);
};

const getWantedSuites = () => {
    const args = process.argv.slice(2);

    if (args[0] === 'all') {
        return Object.keys(SUITES);
    }

    return args.length > 0 ? args : DEFAULT_SUITES;
};

const runSuite = async (suiteName) => {
    const getSuiteFiles = SUITES[suiteName];

    if (!getSuiteFiles) {
        throw new Error(`Unknown test suite "${suiteName}". Available: ${Object.keys(SUITES).join(', ')}, all`);
    }

    console.log(`\n${suiteName}`);

    const startTime = Date.now();

    for (const testFile of getSuiteFiles()) {
        await runTestFile(testFile, suiteName);
    }

    console.log(`  … ${Date.now() - startTime} ms`);
};

const runTestFile = async (testFile, suiteName) => {
    for (const [title, test] of require(testFile)) {
        console.log(`  ${title}`);

        resetState();
        restartExtension();
        ignorePortWatcher();
        blockNetworkInUnitTests(suiteName);
        useEmptyHome();
        guardWrites(WRITABLE_DIRS);

        const checkCountBefore = getCheckCount();

        try {
            await runWithTimeLimit(test);
            checkTreeViews();
            requireChecks(checkCountBefore);
        } catch (error) {
            check('runs without an exception', false, error.stack);
        } finally {
            restoreStubs();
            removeTempDirsOfTest();
        }
    }
};

// A unit test that reaches the real setup would download arduino-cli: on the CI runner it did, unnoticed locally.
// A test that downloads on purpose stubs fetch itself.
const blockNetworkInUnitTests = (suiteName) => {
    if (suiteName !== 'unit') {
        return;
    }

    stub(global, 'fetch', async (url) => {
        throw new Error(`A unit test must not use the network: ${url}`);
    });
};

// Every test gets an empty home folder: no Arduino IDE, no VS Code settings of the computer it runs on.
// os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
const useEmptyHome = () => {
    const homeDir = createTempDir('sot-home-');
    const homeVariables = {
        HOME: homeDir,
        USERPROFILE: homeDir,
        APPDATA: path.join(homeDir, 'AppData', 'Roaming'),
        LOCALAPPDATA: path.join(homeDir, 'AppData', 'Local'),
    };

    for (const [name, dir] of Object.entries(homeVariables)) {
        stub(process.env, name, dir);
    }
};

// Every test that changes a tree view also checks that VS Code could show it
const checkTreeViews = () => {
    if (state.treeErrors.length > 0) {
        check('tree views render without errors', false, state.treeErrors.join(' | '));
    }
};

// A test that returns before its first check would count as passed without testing anything
const requireChecks = (checkCountBefore) => {
    if (getCheckCount() === checkCountBefore) {
        check('checks something', false, 'the test ended without a single check');
    }
};

// The ports of the test machine would decide whether a test port like COM3 counts as connected.
// Instead the board of the test is connected: the port saved in the active project.
const ignorePortWatcher = () => {
    const portWatcher = src('board/portWatcher.js');

    stub(portWatcher, 'setProjectActive', () => { });
    stub(portWatcher, 'runPaused', (task) => task());
    stub(portWatcher, 'getPorts', () => {
        const savedPort = src('project/projects.js').loadActiveProject()?.config.port;

        return savedPort ? [{ port: { address: savedPort } }] : [];
    });
};

const removeTempDirsOfTest = () => {
    try {
        removeTempDirs();
    } catch (error) {
        check('temp folders removed', false, error.message);
    }
};

const runWithTimeLimit = async (test) => {
    const timeLimit = new Promise((resolve) => {
        setTimeout(() => resolve(false), TEST_TIME_LIMIT_MILLISECONDS).unref();
    });
    const testRun = Promise.resolve().then(test).then(() => true);
    const isFinished = await Promise.race([
        testRun,
        timeLimit,
    ]);

    if (!isFinished) {
        check('finished in time, not waiting for an unanswered notification', false);
    }
};

const findTestFiles = (dir) => {
    const fileNames = fs.readdirSync(dir);
    const testFiles = fileNames.filter((file) => file.endsWith('.test.js')).sort();

    return testFiles.map((file) => path.join(dir, file));
};

main().catch((error) => {
    console.error('\nABORTED', error);
    process.exit(2);
});
