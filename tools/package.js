'use strict';

const childProcess = require('child_process');
const path = require('path');

// A launch configuration can only start Node, the VSIX itself is built by the PowerShell script
const packageArgs = [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(__dirname, 'package.ps1'),
];

childProcess.execFileSync('powershell', packageArgs, { stdio: 'inherit' });
