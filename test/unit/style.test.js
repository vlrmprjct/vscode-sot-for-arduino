'use strict';

const fs = require('fs');
const path = require('path');
const { check } = require('../support/toolkit');
const { createTempDir, removeDir } = require('../support/helpers');
const { findViolations, checkFile } = require('../checks/style');
const { findDeepNesting } = require('../checks/nestingFinder');

const KNOWN_VIOLATIONS = [
    'const a = 1;',
    'if (ready) return;',
    'for (const item of list) run(item);',
    'ready && start();',
    'const both = () => { first(); second(); };',
    'items.map(x => x.id);',
    '} catch (e) {',
    `const total = ${'value + '.repeat(15)}value;`,
    "const label = isFirst ? 'first' : isSecond ? 'second' : 'other';",
    "    : isSecond ? 'second' : 'other';",
    "const BAUDRATES = [9600, 115200];",
    "const coreList = await cli.runJson(['core', 'list']);",
    "project.update({ port: 'COM9', board: 'arduino:avr:uno' });",
    "return { id: pkg.id, label: pkg.name };",
    '    300, 1200, 2400,',
    'const port = project.config.port;',
    'const fqbn = project.config.board;',
    "    '-b', project.fqbn,",
    "for (const mode of ['normal', 'verbose']) {",
    '    // a comment of two lines',
    '    // inside a body',
    'const createItem = (pkg) => ({ id: pkg.id });',
    "const major = version.split('.')[0];",
    'const name = nameMatch[1];',
    "const key = text.match(/(Ctrl)/)?.[1];",
    'for (const [k, value] of entries) {',
    '    resize(r) {',
];

const ALLOWED_FORMS = [
    'const value = () => { return 1; };',
    'if (ready) {',
    '} else {',
    "const url = /https?:\\/\\//;",
    "const label = isFirst ? 'first' : 'other';",
    "const port = project?.config.port ?? defaultPort;",
    '    ? first',
    "    : 'other';",
    `const question = l10n.t('${'A long translatable text stays one literal. '.repeat(3)}');`,
    "const { first, second } = require('./values');",
    'const keys = Object.entries(table).map(([key, value]) => key);',
    "    ['-I', 'addIncludePath'],",
    "const text = 'a, b';",
    "const single = ['only'];",
    "    check('memory usage shown', isShown, usageText),",
    '    project.sketchDir,',
    'const { port } = project.config;',
    'const { board: fqbn } = project.config;',
    'const port = project.config?.port;',
    'const dirs = cli.getDirs();',
    '    // explains only the next line inside a body',
    'const sum = ([first, second]) => first + second;',
    '    // an external reason above a class method',
    '    async loadData(project) {',
    "const [major] = version.split('.');",
    'const firstFolder = folders?.[0];',
    'const lastEntry = entries[entries.length - 1];',
    'for (const [key, value] of entries) {',
    '    resize(rows) {',
];


const codeFollowsTheRules = () => {
    const violations = findViolations();
    const violationList = violations.map((violation) => `\n      ${violation}`).join('');

    check('src/ and test/ follow the style rules', violations.length === 0, violationList);
};

const styleCheckWorks = () => {
    const dir = createTempDir('sot-style-');
    const sampleFile = path.join(dir, 'sample.js');

    const sampleLines = [
        ...KNOWN_VIOLATIONS,
        ...ALLOWED_FORMS,
    ];

    fs.writeFileSync(sampleFile, sampleLines.join('\n'));

    const foundLines = checkFile(sampleFile).map((violation) => Number(violation.match(/:(?<line>\d+)\s/).groups.line));
    const violationLines = KNOWN_VIOLATIONS.map((line, index) => index + 1);
    const findsAll = violationLines.every((line) => foundLines.includes(line));
    const acceptsAllowed = foundLines.every((line) => line <= KNOWN_VIOLATIONS.length);

    check(`style check finds all ${KNOWN_VIOLATIONS.length} known violations`, findsAll, foundLines.join());
    check('style check accepts the allowed forms', acceptsAllowed, foundLines.join());

    removeDir(dir);
};

const nestingCheckWorks = () => {
    const ifInsideLoop = [
        'for (const item of items) {',
        '    if (item.isReady) {',
        '        run(item);',
        '    }',
        '}',
    ];
    const ifInsideIf = [
        'if (isConnected) {',
        '    if (isReady) {',
        '        start();',
        '    }',
        '}',
    ];
    const threeBlocks = [
        'for (const port of ports) {',
        '    for (const board of port.boards) {',
        '        while (isBusy(board)) {',
        '            wait();',
        '        }',
        '    }',
        '}',
    ];
    const elseIfChain = [
        'if (isFirst) {',
        '    first();',
        '} else if (isSecond) {',
        '    second();',
        '} else {',
        '    other();',
        '}',
    ];

    check('nesting: if inside a loop is fine', findDeepNesting(ifInsideLoop).length === 0);
    check('nesting: else-if chain is fine', findDeepNesting(elseIfChain).length === 0);
    check('nesting: if inside if is found', findDeepNesting(ifInsideIf).length === 1);
    check('nesting: three blocks inside each other are found', findDeepNesting(threeBlocks).length === 1);
};

module.exports = [
    ['style', codeFollowsTheRules],
    ['style check works', styleCheckWorks],
    ['nesting check works', nestingCheckWorks],
];
