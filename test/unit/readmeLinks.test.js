'use strict';

const fs = require('fs');
const path = require('path');
const { check } = require('../support/toolkit');

const EXTENSION_DIR = path.resolve(__dirname, '..', '..');
const RELATIVE_TARGET = /\]\((?!https?:|#|mailto:)(?<target>[^)\s]+)\)/g;

// vsce turns relative links into absolute ones to main (--githubBranch main), so the files have to exist there
const relativeLinksExist = () => {
    const readme = fs.readFileSync(path.join(EXTENSION_DIR, 'readme.md'), 'utf8');
    const targets = [...readme.matchAll(RELATIVE_TARGET)].map((match) => match.groups.target);
    const missing = targets.filter((target) => !fs.existsSync(path.join(EXTENSION_DIR, target)));

    check('readme: every relative link points to an existing file', missing.length === 0, missing.join(', '));
};

module.exports = [
    ['readme links', relativeLinksExist],
];
