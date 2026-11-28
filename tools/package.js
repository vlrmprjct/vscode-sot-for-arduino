'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { toAbsoluteLinks } = require('./readmeLinks');

const ROOT = path.resolve(__dirname, '..');

const writePackageReadme = (tempDir) => {
    const { repository } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const readme = fs.readFileSync(path.join(ROOT, 'readme.md'), 'utf8');
    const readmePath = path.join(tempDir, 'readme.md');

    fs.writeFileSync(readmePath, toAbsoluteLinks(readme, repository.url));

    return readmePath;
};

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sot-package-'));

// A launch configuration can only start Node, the VSIX itself is built by the PowerShell script
const packageArgs = [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(__dirname, 'package.ps1'),
    '-Readme',
    writePackageReadme(tempDir),
];

try {
    childProcess.execFileSync('powershell', packageArgs, { stdio: 'inherit' });
} finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
}
