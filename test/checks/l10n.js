'use strict';

const fs = require('fs');
const path = require('path');

const SOURCE_DIR = path.resolve(__dirname, '..', '..', 'src');


const getSourceTexts = () => {
    const texts = findJsFiles(SOURCE_DIR).flatMap(findTextsInFile);

    return [...new Set(texts)];
};

const findTextsInFile = (file) => {
    const code = fs.readFileSync(file, 'utf8');
    const textMatches = [...code.matchAll(/\bl10n\.t\('(?<text>(?:\\.|[^'\\])*)'/g)];

    return textMatches.map((textMatch) => unescapeLiteral(textMatch.groups.text));
};

const unescapeLiteral = (literal) => {
    return literal.replace(/\\n/g, '\n').replace(/\\(['"\\])/g, '$1');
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

if (require.main === module) {
    for (const text of getSourceTexts()) {
        console.log(JSON.stringify(text));
    }
}

module.exports = {
    getSourceTexts,
};
