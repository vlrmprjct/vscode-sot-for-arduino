'use strict';

const INDENTED_COMMENT = /^\s+\/\//;
const CLASS_MEMBER_HEADER = /^ {4}(?:async |get |set |static )?[\w$]+\s*\(.*\)\s*\{\s*$/;


const findCommentsInBodies = (lines) => {
    return lines.flatMap((line, lineIndex) => {
        const isIndentedComment = INDENTED_COMMENT.test(line);
        const isAboveClassMember = CLASS_MEMBER_HEADER.test(findLineAfterComments(lines, lineIndex));

        if (!isIndentedComment || isAboveClassMember) {
            return [];
        }

        return [
            {
                lineIndex,
                reason: 'comment inside a function body',
            },
        ];
    });
};

const findLineAfterComments = (lines, commentIndex) => {
    const followingLines = lines.slice(commentIndex + 1);

    return followingLines.find((line) => !INDENTED_COMMENT.test(line)) ?? '';
};

module.exports = {
    findCommentsInBodies,
};
