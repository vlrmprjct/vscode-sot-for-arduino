'use strict';

const PRE_RELEASE_SUFFIX = /^(?:alpha|beta|rc|pre|dev)/i;
const SUFFIX_PART_BORDER = /[.-]|(?<=\D)(?=\d)|(?<=\d)(?=\D)/;


// Arduino marks its own patches of a release with a suffix ("2.0.18-arduino.5" > "2.0.18"),
// unlike a pre-release ("1.0.0-rc1" < "1.0.0")
const isNewer = (candidate, installed) => {
    const isComparable = Boolean(candidate) && Boolean(installed) && installed !== '?';

    return isComparable && compareVersions(candidate, installed) > 0;
};

const compareVersions = (left, right) => {
    const [leftRelease, leftSuffix] = splitSuffix(left);
    const [rightRelease, rightSuffix] = splitSuffix(right);

    return compareParts(leftRelease.split('.'), rightRelease.split('.')) || compareSuffixes(leftSuffix, rightSuffix);
};

const splitSuffix = (version) => {
    const [release, ...suffixParts] = version.replace(/^v/, '').split('-');

    return [
        release,
        suffixParts.join('-'),
    ];
};

const compareSuffixes = (left, right) => {
    const rankDifference = rankSuffix(left) - rankSuffix(right);

    return rankDifference || compareParts(left.split(SUFFIX_PART_BORDER), right.split(SUFFIX_PART_BORDER));
};

const rankSuffix = (suffix) => {
    if (!suffix) {
        return 0;
    }

    return PRE_RELEASE_SUFFIX.test(suffix) ? -1 : 1;
};

const compareParts = (leftParts, rightParts) => {
    const partCount = Math.max(leftParts.length, rightParts.length);

    for (let index = 0; index < partCount; index += 1) {
        const difference = compareVersionPart(leftParts[index] ?? '0', rightParts[index] ?? '0');

        if (difference !== 0) {
            return difference;
        }
    }

    return 0;
};

const compareVersionPart = (left, right) => {
    const areNumbers = isNumber(left) && isNumber(right);

    if (areNumbers) {
        return Number(left) - Number(right);
    }

    return left.localeCompare(right);
};

const isNumber = (text) => {
    return /^\d+$/.test(text);
};

module.exports = {
    isNewer,
};
