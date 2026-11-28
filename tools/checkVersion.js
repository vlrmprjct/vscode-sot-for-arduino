'use strict';

const { isNewer } = require('../src/common/versions');
const { version: branchVersion } = require('../package.json');

const [mainPackageText] = process.argv.slice(2);
const { version: mainVersion } = JSON.parse(mainPackageText);

if (!isNewer(branchVersion, mainVersion)) {
    console.error(`package.json has version ${branchVersion}, it has to be newer than ${mainVersion} on main.`);
    process.exit(1);
}

console.log(`Version ${mainVersion} → ${branchVersion}`);
