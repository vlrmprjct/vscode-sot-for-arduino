'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src, createMemento, findSotFolder } = require('../support/toolkit');
const { createTempDir } = require('../support/helpers');

const SOT_FOLDER = findSotFolder();
const CLI_DIR = SOT_FOLDER ? path.join(SOT_FOLDER, 'cli') : '';


const findCliExe = () => {
    if (!CLI_DIR || !fs.existsSync(CLI_DIR)) {
        return undefined;
    }

    return fs.readdirSync(CLI_DIR).find((file) => file.startsWith('arduino-cli'));
};

const CLI_EXE = findCliExe();

const firstStart = async () => {
    const dir = createTempDir('sot-first-');

    fs.mkdirSync(path.join(dir, 'cli'));
    fs.copyFileSync(path.join(CLI_DIR, CLI_EXE), path.join(dir, 'cli', CLI_EXE));

    const context = {
        subscriptions: [],
        globalState: createMemento(),
    };
    const views = src('packages/packageViews.js').registerPackageViews(context, () => { });

    check('without SoT folder: view empty (welcome text)', views.lib.getChildren().length === 0);

    const cli = src('cli/cli.js');
    const progressTitles = [];
    const { runWithProgress: originalRunWithProgress } = cli;

    stub(cli, 'runWithProgress', (args, options) => {
        progressTitles.push(options.title);
        return originalRunWithProgress(args, options);
    });

    state.answers.push(dir, undefined);

    const startTime = Date.now();

    await src('setup/sotSetup.js').selectRoot();

    for (const view of Object.values(views)) {
        view.resetView();
    }

    await Promise.all(Object.values(views).map((view) => view.runningLoad));

    const expectedTitles = [
        'Loading board catalog (once)',
        'Loading library catalog (once)',
    ];
    const isBasicSetupOffered = state.said.some((message) => message.startsWith('Install the basic setup'));
    const areViewsFilled = views.lib.getChildren().length > 0 && views.core.getChildren().length > 0;

    check('arduino-cli.yaml created', fs.existsSync(path.join(dir, 'arduino-cli.yaml')));
    check('catalogs loaded visibly', progressTitles.join() === expectedTitles.join(), progressTitles.join(' | '));
    check('basic setup offered', isBasicSetupOffered);
    check('views fill themselves', areViewsFilled, `${Date.now() - startTime} ms`);

    await src('cli/cliLock.js').waitForBackgroundTask();
    await cli.waitForQueries();
};

const skipped = () => { };

module.exports = CLI_EXE
    ? [
        ['first start', firstStart],
    ]
    : [
        ['skipped: no arduino-cli in the SoT folder to copy', skipped],
    ];
