'use strict';

const fs = require('fs');
const path = require('path');
const { check } = require('../support/toolkit');
const { toAbsoluteLinks } = require('../../tools/readmeLinks');

const EXTENSION_DIR = path.resolve(__dirname, '..', '..');
const REPOSITORY_URL = 'https://github.com/owner/repo.git';
const RELATIVE_TARGET = /\]\((?!https?:|#|mailto:)(?<target>[^)\s]+)\)/g;

const findRelativeTargets = (markdown) => [...markdown.matchAll(RELATIVE_TARGET)].map((match) => match.groups.target);

const rewritesRelativeLinks = () => {
    const markdown = [
        '![Overview](docs/images/overview.png)',
        'See [comparison](docs/comparison.md) and [settings](#settings).',
        '[![CI](https://example.com/badge.svg)](https://example.com/ci)',
    ].join('\n');
    const [image, link, badge] = toAbsoluteLinks(markdown, REPOSITORY_URL).split('\n');

    check(
        'image: raw file of main',
        image === '![Overview](https://raw.githubusercontent.com/owner/repo/main/docs/images/overview.png)',
        image,
    );
    check(
        'link: file page of main, anchor unchanged',
        link === 'See [comparison](https://github.com/owner/repo/blob/main/docs/comparison.md) and [settings](#settings).',
        link,
    );
    check('absolute links stay as they are', badge === '[![CI](https://example.com/badge.svg)](https://example.com/ci)', badge);
};

const readmeLinksWorkInPackage = () => {
    const readme = fs.readFileSync(path.join(EXTENSION_DIR, 'readme.md'), 'utf8');
    const { repository } = JSON.parse(fs.readFileSync(path.join(EXTENSION_DIR, 'package.json'), 'utf8'));
    const missing = findRelativeTargets(readme).filter((target) => !fs.existsSync(path.join(EXTENSION_DIR, target)));
    const leftover = findRelativeTargets(toAbsoluteLinks(readme, repository.url));

    check('readme: every relative link points to an existing file', missing.length === 0, missing.join(', '));
    check('packaged readme: no relative links left', leftover.length === 0, leftover.join(', '));
};

module.exports = [
    ['relative links become absolute', rewritesRelativeLinks],
    ['readme links work in the package', readmeLinksWorkInPackage],
];
