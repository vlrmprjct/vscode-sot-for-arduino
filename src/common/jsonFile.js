'use strict';

const fs = require('fs');
const path = require('path');


const readJsonFile = (file) => {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
};

const readJsonFileOrDefault = (file, defaultContent) => {
    try {
        return readJsonFile(file);
    } catch {
        return defaultContent;
    }
};

const writeJsonFile = (file, content) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(content, null, 4)}\n`);
};

module.exports = {
    readJsonFile,
    readJsonFileOrDefault,
    writeJsonFile,
};
