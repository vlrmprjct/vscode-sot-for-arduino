'use strict';

const path = require('path');


// path.relative ignores the case on Windows ("c:\Users" and "C:\users" are the same folder), not on Linux
const isSameFolder = (dir, otherDir) => {
    return path.relative(path.resolve(dir), path.resolve(otherDir)) === '';
};

module.exports = {
    isSameFolder,
};
