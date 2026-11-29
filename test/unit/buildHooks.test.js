'use strict';

const fs = require('fs');
const path = require('path');
const { state, stub, check, src } = require('../support/toolkit');
const { createProjectDir, openProject, removeDir, runAsCommand } = require('../support/helpers');
const { vscode } = require('../support/vscodeMock');

const HOOK_SCRIPT = [
    "const fs = require('fs');",
    "fs.appendFileSync('steps.txt', `${process.argv[2]},`);",
    "process.exitCode = process.argv[2] === 'fail' ? 3 : 0;",
    "if (process.argv[2] === 'hang') { setInterval(() => { }, 1000); }",
];


const createHookProject = (hooks) => {
    const dir = createProjectDir({
        board: 'arduino:avr:uno',
        ...hooks,
    });

    fs.writeFileSync(path.join(dir, 'hook.js'), HOOK_SCRIPT.join('\n'));

    return dir;
};

const hookCommand = (step) => {
    return `"${process.execPath}" hook.js ${step}`;
};

const readSteps = (dir) => {
    const stepsFile = path.join(dir, 'steps.txt');

    return fs.existsSync(stepsFile) ? fs.readFileSync(stepsFile, 'utf8') : '';
};

const stubCompiler = (dir) => {
    stub(src('cli/cli.js'), 'runWithProgress', async () => {
        fs.appendFileSync(path.join(dir, 'steps.txt'), 'compile,');
        return true;
    });
};

const hooksRunAroundTheBuild = async () => {
    const dir = createHookProject({
        prebuild: hookCommand('pre'),
        postbuild: hookCommand('post'),
    });

    stubCompiler(dir);
    await runAsCommand(() => src('build/build.js').build(openProject(dir)));

    check('prebuild, compiler, postbuild in this order, in the project folder', readSteps(dir) === 'pre,compile,post,', readSteps(dir));
    check('no message after a successful build', state.said.length === 0, state.said.join(' | '));

    removeDir(dir);
};

const failedHookStopsTheBuild = async () => {
    const dir = createHookProject({
        prebuild: hookCommand('fail'),
        postbuild: hookCommand('post'),
    });

    stubCompiler(dir);
    await runAsCommand(() => src('build/build.js').build(openProject(dir)));

    const isFailureShown = state.said.some((message) => message.startsWith('ERROR') && message.includes('failed'));

    check('failed prebuild: no compiler, no postbuild', readSteps(dir) === 'fail,', readSteps(dir));
    check('failed prebuild: message names the failure', isFailureShown, state.said.join(' | '));

    removeDir(dir);
};

const cancelHangingHook = async () => {
    const dir = createHookProject({ prebuild: hookCommand('hang') });
    const cancelWhenStarted = {
        isCancellationRequested: false,
        onCancellationRequested: (cancel) => {
            const timer = setInterval(() => {
                if (readSteps(dir)) {
                    clearInterval(timer);
                    cancelWhenStarted.isCancellationRequested = true;
                    cancel();
                }
            }, 20);
        },
    };

    stubCompiler(dir);
    stub(vscode.window, 'withProgress', (options, task) => task({ report: () => { } }, cancelWhenStarted));
    await runAsCommand(() => src('build/build.js').build(openProject(dir)));

    const nextTask = await src('cli/cliLock.js').runExclusively('Next', async () => 'runs');

    check('hanging hook: cancel stops it, no compiler', readSteps(dir) === 'hang,', readSteps(dir));
    check('hanging hook: cancel is silent', state.said.length === 0, state.said.join(' | '));
    check('hanging hook: lock is free again', nextTask === 'runs');

    removeDir(dir);
};

module.exports = [
    ['pre- and postbuild hooks', hooksRunAroundTheBuild],
    ['failed hook stops the build', failedHookStopsTheBuild],
    ['hanging hook can be cancelled', cancelHangingHook],
];
