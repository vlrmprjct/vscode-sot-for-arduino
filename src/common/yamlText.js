'use strict';


// Only indented keys, the values arduino-cli reads (data, user) sit below "directories:".
const parseIndentedYamlValue = (yaml, key) => {
    const valueMatch = yaml.match(new RegExp(`^\\s+${key}:\\s*(?<value>.+?)\\s*$`, 'm'));
    const value = valueMatch?.groups.value ?? '';

    return value.replace(/^["']|["']$/g, '');
};

const parseYamlList = (yaml, key) => {
    const listMatch = yaml.match(new RegExp(`${key}:\\s*(?<list>(?:\\r?\\n\\s*-\\s*\\S+)+)`));
    const listBlock = listMatch?.groups.list ?? '';
    const itemMatches = listBlock.matchAll(/-\s*(?<item>\S+)/g);

    return [...itemMatches].map((itemMatch) => itemMatch.groups.item);
};

module.exports = {
    parseIndentedYamlValue,
    parseYamlList,
};
