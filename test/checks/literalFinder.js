'use strict';

// A regex can only start after an operator or an opening bracket, otherwise "/" is a division.
const MASKED_PARTS = /(\/\/.*$)|('(?:\\.|[^'\\])*')|("(?:\\.|[^"\\])*")|(`(?:\\.|[^`\\])*`)|((?<=(?:^|[(,=:[!&|?{};]|\breturn)\s*)\/(?:\\.|[^/\\\n])+\/[gimsuy]*)/g;

const OPENING_BRACKETS = '{[(';
const CLOSING_BRACKETS = '}])';
const DECLARATION_BEFORE = /\b(?:const|let|var)\s*$/;
const ASSIGNMENT_AFTER = /^\s*=(?![=>])/;
const PARAMETER_BEFORE = /[(,]\s*$/;
const PARAMETERS_AFTER = /^\s*\)\s*(?:=>|\{)/;
const OBJECT_START_AFTER = /(?:[(,=:[?]|\breturn|^)\s*$/;
const ARRAY_START_AFTER = /(?:=>|[(,=:[?{]|\breturn|\bof|^)\s*$/;


const findOneLineLiterals = (line) => {
    const code = maskCode(line);

    return findBracketPairs(code).filter((pair) => {
        const isLiteral = isLiteralStart(code, pair) && !isDestructuring(code, pair);
        const hasSeveralEntries = pair.entryRanges.length >= 2;

        return isLiteral && hasSeveralEntries && !isTableRow(code, pair);
    });
};

const hasSeveralEntriesInListLine = (line) => {
    const code = maskCode(line).trimEnd();

    if (!code.endsWith(',')) {
        return false;
    }

    const nesting = [];

    for (let index = 0; index < code.length - 1; index += 1) {
        const character = code[index];

        if (OPENING_BRACKETS.includes(character)) {
            nesting.push(character);
        } else if (CLOSING_BRACKETS.includes(character)) {
            nesting.pop();
        } else if (character === ',' && nesting.length === 0) {
            return true;
        }
    }

    return false;
};

const maskCode = (line) => {
    return line.replace(MASKED_PARTS, (part, comment) => {
        if (comment) {
            return ' '.repeat(part.length);
        }

        return part[0] + 'x'.repeat(part.length - 2) + part.at(-1);
    });
};


const findBracketPairs = (code) => {
    const openPositions = [];
    const pairs = [];

    for (let index = 0; index < code.length; index += 1) {
        const character = code[index];

        if (OPENING_BRACKETS.includes(character)) {
            openPositions.push(index);
        } else if (CLOSING_BRACKETS.includes(character) && openPositions.length > 0) {
            const open = openPositions.pop();

            pairs.push({
                open,
                close: index,
                kind: code[open],
                entryRanges: findEntryRanges(code, open, index),
            });
        }
    }

    return pairs.filter((pair) => pair.kind !== '(');
};

const findEntryRanges = (code, open, close) => {
    const topLevelCommas = [];
    const nesting = [];

    for (let index = open + 1; index < close; index += 1) {
        const character = code[index];

        if (OPENING_BRACKETS.includes(character)) {
            nesting.push(character);
        } else if (CLOSING_BRACKETS.includes(character)) {
            nesting.pop();
        } else if (character === ',' && nesting.length === 0) {
            topLevelCommas.push(index);
        }
    }

    const boundaries = [
        open,
        ...topLevelCommas,
        close,
    ];

    const ranges = boundaries.slice(0, -1).map((boundary, index) => {
        return [
            boundary + 1,
            boundaries[index + 1],
        ];
    });

    return ranges.filter(([start, end]) => code.slice(start, end).trim() !== '');
};

const isLiteralStart = (code, pair) => {
    const codeBefore = code.slice(0, pair.open);
    const startPattern = pair.kind === '{' ? OBJECT_START_AFTER : ARRAY_START_AFTER;

    return startPattern.test(codeBefore);
};

const isTableRow = (code, pair) => {
    const lineContent = code.trim().replace(/,$/, '');
    const isWholeLine = lineContent === code.slice(pair.open, pair.close + 1);

    return isWholeLine && pair.kind === '[';
};

const isDestructuring = (code, pair) => {
    const codeBefore = code.slice(0, pair.open);
    const codeAfter = code.slice(pair.close + 1);

    const isDeclaration = DECLARATION_BEFORE.test(codeBefore);
    const isAssignmentTarget = ASSIGNMENT_AFTER.test(codeAfter);
    const isParameter = PARAMETER_BEFORE.test(codeBefore) && PARAMETERS_AFTER.test(codeAfter);

    return isDeclaration || isAssignmentTarget || isParameter;
};

module.exports = {
    findOneLineLiterals,
    hasSeveralEntriesInListLine,
    maskCode,
};
