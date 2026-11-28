'use strict';

const { maskCode } = require('./literalFinder');

const CONTROL_BLOCK_START = /^\s*(?:\}\s*)?(?<keyword>if|else|for|while|switch|try|catch|finally|do)\b.*\{\s*$/;
const CONDITION_KEYWORDS = [
    'if',
    'else',
    'switch',
];
const MAX_CONTROL_DEPTH = 2;


const findDeepNesting = (lines) => {
    const openBlocks = [];
    const violations = [];

    for (const [lineIndex, line] of lines.entries()) {
        const code = maskCode(line);
        const indent = code.search(/\S/);

        if (indent < 0) {
            continue;
        }

        closeEndedBlocks(openBlocks, indent);

        const blockMatch = code.match(CONTROL_BLOCK_START);

        if (!blockMatch) {
            continue;
        }

        const isCondition = CONDITION_KEYWORDS.includes(blockMatch.groups.keyword);
        const reason = getNestingReason(openBlocks, isCondition);

        if (reason) {
            violations.push({
                lineIndex,
                reason,
            });
        }

        openBlocks.push({
            indent,
            isCondition,
        });
    }

    return violations;
};

const closeEndedBlocks = (openBlocks, indent) => {
    while (openBlocks.length > 0 && openBlocks.at(-1).indent >= indent) {
        openBlocks.pop();
    }
};

const getNestingReason = (openBlocks, isCondition) => {
    const isInsideCondition = openBlocks.some((block) => block.isCondition);

    if (isCondition && isInsideCondition) {
        return 'condition inside a condition';
    }

    if (openBlocks.length >= MAX_CONTROL_DEPTH) {
        return `more than ${MAX_CONTROL_DEPTH} control blocks inside each other`;
    }

    return '';
};

module.exports = {
    findDeepNesting,
};
