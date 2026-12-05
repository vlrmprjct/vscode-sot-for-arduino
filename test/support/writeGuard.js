'use strict';

const fs = require('fs');
const path = require('path');
const { stub } = require('./toolkit');

// Which arguments of a writing fs function are paths that get written: [name, argument indexes]
const SYNC_WRITERS = [
    ['writeFileSync', [0]],
    ['appendFileSync', [0]],
    ['mkdirSync', [0]],
    ['mkdtempSync', [0]],
    ['rmSync', [0]],
    ['rmdirSync', [0]],
    ['unlinkSync', [0]],
    ['renameSync', [0, 1]],
    ['copyFileSync', [1]],
    ['cpSync', [1]],
    ['symlinkSync', [1]],
];
const PROMISE_WRITERS = [
    ['writeFile', [0]],
    ['appendFile', [0]],
    ['mkdir', [0]],
    ['mkdtemp', [0]],
    ['rm', [0]],
    ['rmdir', [0]],
    ['unlink', [0]],
    ['rename', [0, 1]],
    ['copyFile', [1]],
    ['cp', [1]],
    ['symlink', [1]],
];


// A test may only write into the given folders (temp folder, build folders of the test projects).
// The extension runs on computers whose folders are unknown, a test must never change the one it runs on.
const guardWrites = (allowedDirs) => {
    for (const [name, pathIndexes] of SYNC_WRITERS) {
        stub(fs, name, createGuardedWriter(fs[name], name, pathIndexes, allowedDirs));
    }

    for (const [name, pathIndexes] of PROMISE_WRITERS) {
        stub(fs.promises, name, createGuardedWriter(fs.promises[name], `promises.${name}`, pathIndexes, allowedDirs));
    }
};

const createGuardedWriter = (writer, name, pathIndexes, allowedDirs) => {
    return (...args) => {
        for (const index of pathIndexes) {
            requireAllowedPath(String(args[index]), name, allowedDirs);
        }

        return writer(...args);
    };
};

const requireAllowedPath = (file, name, allowedDirs) => {
    const isAllowed = allowedDirs.some((dir) => isInsideDir(file, dir));

    if (!isAllowed) {
        throw new Error(`A test must not write outside its temp folder: fs.${name}(${file})`);
    }
};

// path.relative ignores the case on Windows, a long path (\\?\C:\…) of fs.cp is turned into a normal one
const isInsideDir = (file, dir) => {
    const normalFile = file.replace(/^\\\\\?\\/, '');
    const relativePath = path.relative(dir, path.resolve(normalFile));

    return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
};

module.exports = {
    guardWrites,
};
