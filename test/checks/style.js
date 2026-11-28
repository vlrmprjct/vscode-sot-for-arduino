'use strict';

const fs = require('fs');
const path = require('path');
const { findOneLineLiterals, hasSeveralEntriesInListLine, maskCode } = require('./literalFinder');
const { findDeepNesting } = require('./nestingFinder');
const { findCommentsInBodies } = require('./commentFinder');

const EXTENSION_DIR = path.resolve(__dirname, '..', '..');
const CHECKED_FOLDERS = [
    'src',
    'test',
];
const MAX_LINE_LENGTH = 120;
const MIN_LONG_LITERAL_LENGTH = 60;

const DECLARED_NAME = /\b(?:const|let|var)\s+(?<name>[A-Za-z_$][\w$]*)\b/g;
const DESTRUCTURED_NAMES = /\b(?:const|let|var)\s+(?<name>[[{][^=]*?[\]}])\s*(?:=|of\b)/g;
const PARAMETER_LIST = /\((?<name>[^()]*)\)\s*=>/g;
const METHOD_PARAMETERS = /^\s+(?:async |static |get |set )?(?!(?:if|for|while|switch|catch)\b)[\w$]+\s*\((?<name>[^()]*)\)\s*\{/g;
const SINGLE_PARAMETER = /(?:^|[\s(,=])(?<name>[A-Za-z_$][\w$]*)\s*=>/g;
const CATCH_NAME = /\bcatch\s*\(\s*(?<name>[\w$]+)\s*\)/g;

const STRING_LITERAL = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
const REGEX_LITERAL = /\/(?:\\.|[^/\\\n])+\/[gimsuy]*/g;


const hasSingleLetterName = (code) => {
    const names = [
        ...findNames(code, DECLARED_NAME),
        ...findNames(code, DESTRUCTURED_NAMES).flatMap(getNamesInList),
        ...findNames(code, PARAMETER_LIST).flatMap(getNamesInList),
        ...findNames(code, METHOD_PARAMETERS).flatMap(getNamesInList),
        ...findNames(code, SINGLE_PARAMETER),
        ...findNames(code, CATCH_NAME),
    ];

    return names.some(isSingleLetter);
};

const hasBlockWithoutBraces = (code) => {
    const isBlockStatement = /\b(?:if|else|for|while)\b/.test(code);
    const endsWithBrace = /\{\s*$/.test(code.trimEnd());

    return isBlockStatement && !endsWithBrace;
};

const hasShortCircuitStatement = (code) => {
    return /^\s*[\w$.?()[\]!]+\s*(?:&&|\|\|)\s*[\w$.]+\(.*\);?\s*$/.test(code);
};

const hasSeveralStatementsInOneLine = (code) => {
    return /\{[^{}]*;\s*[^\s{}][^{}]*\}/.test(code);
};

const hasNestedTernary = (code) => {
    const codeWithoutOptionalChaining = code.replace(/\?\?|\?\./g, '');
    const questionMarks = codeWithoutOptionalChaining.match(/\?/g) ?? [];
    const continuesTernary = /^\s*:/.test(code);

    return questionMarks.length >= 2 || (continuesTernary && questionMarks.length >= 1);
};

const hasOneLineLiteral = (code, line) => {
    return findOneLineLiterals(line).length > 0 || hasSeveralEntriesInListLine(line);
};

const hasObjectExpressionBody = (code) => {
    return /=>\s*\(\{/.test(code);
};

const hasIndexOnResult = (code) => {
    return /(?:\)|[mM]atch\w*)(?:\?\.)?\[\d+\]/.test(code);
};

const hasPropertyCopy = (code) => {
    return /\bconst\s+[A-Za-z_$][\w$]*\s*=\s*[\w$]+(?:\.[\w$]+)+\s*;/.test(code);
};

const isTooLong = (code, line) => {
    const literals = [
        ...(line.match(STRING_LITERAL) ?? []),
        ...(line.match(REGEX_LITERAL) ?? []),
    ];
    const hasLongLiteral = literals.some((literal) => literal.length >= MIN_LONG_LITERAL_LENGTH);

    return line.length > MAX_LINE_LENGTH && !hasLongLiteral;
};

const RULES = [
    {
        name: `line longer than ${MAX_LINE_LENGTH} characters`,
        isViolated: isTooLong,
    },
    {
        name: 'single-letter name',
        isViolated: hasSingleLetterName,
    },
    {
        name: 'if/else/for/while without braces over several lines',
        isViolated: hasBlockWithoutBraces,
    },
    {
        name: 'short-circuit statement instead of if',
        isViolated: hasShortCircuitStatement,
    },
    {
        name: 'several statements in a one-line block',
        isViolated: hasSeveralStatementsInOneLine,
    },
    {
        name: 'nested ternary',
        isViolated: hasNestedTernary,
    },
    {
        name: 'object or array with several entries in one line',
        isViolated: hasOneLineLiteral,
    },
    {
        name: 'property copied instead of destructured',
        isViolated: hasPropertyCopy,
    },
    {
        name: 'object returned by a short arrow function instead of a block body',
        isViolated: hasObjectExpressionBody,
    },
    {
        name: 'index on a result instead of destructuring or a named group',
        isViolated: hasIndexOnResult,
    },
];


const findViolations = () => {
    const files = CHECKED_FOLDERS.flatMap((folder) => findJsFiles(path.join(EXTENSION_DIR, folder)));

    return files.flatMap(checkFile);
};

const checkFile = (file) => {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const relativeFile = path.relative(EXTENSION_DIR, file);

    const formatViolation = (lineIndex, ruleName) => {
        return `${relativeFile}:${lineIndex + 1}  ${ruleName}:  ${lines[lineIndex].trim()}`;
    };

    const lineViolations = lines.flatMap((line, lineIndex) => {
        const code = maskCode(line);
        const brokenRules = RULES.filter((rule) => rule.isViolated(code, line));

        return brokenRules.map((rule) => formatViolation(lineIndex, rule.name));
    });
    const blockViolations = [
        ...findDeepNesting(lines),
        ...findCommentsInBodies(lines),
    ];

    return [
        ...lineViolations,
        ...blockViolations.map(({ lineIndex, reason }) => formatViolation(lineIndex, reason)),
    ];
};

const findJsFiles = (folder) => {
    const entries = fs.readdirSync(folder, { withFileTypes: true });

    return entries.flatMap((entry) => {
        const fullPath = path.join(folder, entry.name);

        if (entry.isDirectory()) {
            return findJsFiles(fullPath);
        }

        return entry.name.endsWith('.js') ? [fullPath] : [];
    });
};

const findNames = (code, pattern) => {
    const nameMatches = [...code.matchAll(pattern)];

    return nameMatches.map((nameMatch) => nameMatch.groups.name);
};

const getNamesInList = (list) => {
    const listWithCommas = list.replace(/[{}[\]]/g, ',');
    const parts = listWithCommas.split(',');
    const names = parts.map((part) => part.replace(/^.*:/, ''));

    return names.filter((name) => name.trim());
};

const isSingleLetter = (name) => {
    const nameWithoutSpread = name.trim().replace(/^\.\.\./, '');
    const [nameBeforeDefault] = nameWithoutSpread.split('=');

    return /^[A-Za-z_$]$/.test(nameBeforeDefault.trim());
};

if (require.main === module) {
    for (const violation of findViolations()) {
        console.log(violation);
    }
}

module.exports = {
    findViolations,
    checkFile,
};
