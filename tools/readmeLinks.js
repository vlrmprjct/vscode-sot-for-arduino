'use strict';

const RELATIVE_LINK = /(!?)\[([^\]]*)\]\((?!https?:|#|mailto:)([^)\s]+)\)/g;
const GITHUB_REPOSITORY = /github\.com\/(?<repository>[^/]+\/[^/]+?)(?:\.git)?$/;

// VS Code shows the readme of an installed extension without the repository files, so relative paths would break
const toAbsoluteLinks = (markdown, repositoryUrl, branch = 'main') => {
    const { repository } = repositoryUrl.match(GITHUB_REPOSITORY).groups;
    const fileBase = `https://github.com/${repository}/blob/${branch}/`;
    const imageBase = `https://raw.githubusercontent.com/${repository}/${branch}/`;

    return markdown.replace(RELATIVE_LINK, (link, image, text, target) => {
        const base = image ? imageBase : fileBase;

        return `${image}[${text}](${base}${target})`;
    });
};

module.exports = { toAbsoluteLinks };
