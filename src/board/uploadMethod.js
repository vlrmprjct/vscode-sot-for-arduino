'use strict';

const fs = require('fs');
const path = require('path');
const cli = require('../cli/cli');
const boardData = require('./boardData');


// Every arduino-cli call loads all platforms, the status bar would ask "board details" at every start
const needsProgrammerForUpload = async (project) => {
    const { board: fqbn } = project.config;
    const savedAnswer = boardData.getSavedNeedsProgrammer(fqbn);

    if (savedAnswer !== undefined) {
        return savedAnswer;
    }

    const details = await loadDetailsOfInstalledBoard(project);

    if (!details) {
        return false;
    }

    const needsProgrammer = readUploadMethod(project, details);

    boardData.rememberNeedsProgrammer(fqbn, needsProgrammer);

    return needsProgrammer;
};

const loadDetailsOfInstalledBoard = async (project) => {
    try {
        return await boardData.loadBoardDetails(project);
    } catch {
        return null;
    }
};

// A board without upload protocol has no bootloader (ATtiny85 "No bootloader"), only a programmer can write it.
// The Arduino IDE then uploads with the programmer as well.
// ESP32, RP2040 and others set the protocol with their upload tool in platform.txt instead of the board.
// A tool of another package ("arduino:avrdude") is defined there, so its protocol stays unknown here.
const readUploadMethod = (project, details) => {
    const boardProperties = parseProperties(details.build_properties ?? []);
    const uploadTool = boardProperties.get('upload.tool');
    const isToolOfThisPackage = Boolean(uploadTool) && !uploadTool.includes(':');

    const hasBoardProtocol = boardProperties.has('upload.protocol');

    if (!isToolOfThisPackage || hasBoardProtocol) {
        return false;
    }

    const platformProperties = readPlatformProperties(project.config.board, details.version);

    // Not found (e.g. a package in the hardware folder of the sketchbook): unknown, so the normal upload
    if (!platformProperties) {
        return false;
    }

    return !platformProperties.has(`tools.${uploadTool}.upload.protocol`);
};

const readPlatformProperties = (fqbn, version) => {
    const [vendor, architecture] = fqbn.split(':');
    const platformDir = path.join(cli.getDirs().data, 'packages', vendor, 'hardware', architecture, version ?? '');

    try {
        const platformText = fs.readFileSync(path.join(platformDir, 'platform.txt'), 'utf8');

        return parseProperties(platformText.split(/\r?\n/));
    } catch {
        return null;
    }
};

const parseProperties = (lines) => {
    const propertyLines = lines.filter((line) => line.includes('='));
    const pairs = propertyLines.map((line) => {
        const separator = line.indexOf('=');

        return [
            line.slice(0, separator).trim(),
            line.slice(separator + 1).trim(),
        ];
    });

    return new Map(pairs);
};

module.exports = {
    needsProgrammerForUpload,
};
