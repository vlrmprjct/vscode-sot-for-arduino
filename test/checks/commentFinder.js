'use strict';

const INDENTED_COMMENT = /^\s+\/\//;
const CLASS_MEMBER_HEADER = /^ {4}(?:async |get |set |static )?[\w$]+\s*\(.*\)\s*\{\s*$/;


const findCommentsInBodies = (lines) => {
    return lines.flatMap((line, lineIndex) => {
        const isIndentedComment = INDENTED_COMMENT.test(line);
        const isAboveClassMember = CLASS_MEMBER_HEADER.test(findLineAfterComments(lines, lineIndex));
        const isSingleLine = !isComment(lines[lineIndex - 1]) && !isComment(lines[lineIndex + 1]);

        if (!isIndentedComment || isAboveClassMember || isSingleLine) {
            return [];
        }

        return [
            {
                lineIndex,
                reason: 'comment of several lines inside a function body',
            },
        ];
    });
};

const isComment = (line) => {
    return INDENTED_COMMENT.test(line ?? '');
};

const findLineAfterComments = (lines, commentIndex) => {
    const followingLines = lines.slice(commentIndex + 1);

    return followingLines.find((line) => !INDENTED_COMMENT.test(line)) ?? '';
};

module.exports = {
    findCommentsInBodies,
};
