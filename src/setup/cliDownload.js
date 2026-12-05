'use strict';

const vscode = require('vscode');
const crypto = require('crypto');

const { l10n } = vscode;

const LATEST_RELEASE_URL = 'https://api.github.com/repos/arduino/arduino-cli/releases/latest';
const DOWNLOAD_URL = 'https://downloads.arduino.cc/arduino-cli/';
const FETCH_TIMEOUT_MILLISECONDS = 5 * 60 * 1000;

const ARCHIVE_PLATFORM_NAMES = {
    win32: 'Windows',
    darwin: 'macOS',
    linux: 'Linux',
};
// "arm" is taken as ARMv7 (Raspberry Pi 2 and newer), the ARMv6 build is not told apart
const ARCHIVE_ARCHITECTURE_NAMES = {
    x64: '64bit',
    arm64: 'ARM64',
    arm: 'ARMv7',
    ia32: '32bit',
};


const loadLatestCliVersion = async () => {
    const response = await fetchOrFail(LATEST_RELEASE_URL);
    const release = await response.json();

    return release.tag_name.replace(/^v/, '');
};

const downloadArchive = async (version) => {
    const archiveName = getArchiveName(version);
    const archiveResponse = await fetchOrFail(`${DOWNLOAD_URL}${archiveName}`);
    const content = Buffer.from(await archiveResponse.arrayBuffer());
    const checksumResponse = await fetchOrFail(`${DOWNLOAD_URL}${version}-checksums.txt`);
    const expectedChecksum = parseChecksums(await checksumResponse.text()).get(archiveName);
    const actualChecksum = crypto.createHash('sha256').update(content).digest('hex');

    if (actualChecksum !== expectedChecksum) {
        throw new Error(l10n.t('{0} does not match its published checksum and is not used.', archiveName));
    }

    return {
        archiveName,
        content,
    };
};

// One line per file: "<sha256>  <file name>"
const parseChecksums = (checksumText) => {
    const allLines = checksumText.split(/\r?\n/);
    const lines = allLines.filter((line) => line.trim());
    const pairs = lines.map((line) => {
        const [checksum, fileName] = line.trim().split(/\s+/);

        return [
            fileName,
            checksum,
        ];
    });

    return new Map(pairs);
};

// Windows on ARM runs the 64-bit build, older arduino-cli versions have no Windows ARM64 build
const getArchiveName = (version, platform = process.platform, processorArchitecture = process.arch) => {
    const isWindows = platform === 'win32';
    const platformName = ARCHIVE_PLATFORM_NAMES[platform] ?? ARCHIVE_PLATFORM_NAMES.linux;
    const isWindowsOnArm = isWindows && processorArchitecture === 'arm64';
    const architecture = isWindowsOnArm ? '64bit' : ARCHIVE_ARCHITECTURE_NAMES[processorArchitecture];
    const extension = isWindows ? 'zip' : 'tar.gz';

    if (!architecture) {
        throw new Error(l10n.t('arduino-cli is not available for {0} {1}.', platformName, processorArchitecture));
    }

    return `arduino-cli_${version}_${platformName}_${architecture}.${extension}`;
};

const fetchOrFail = async (url) => {
    const requestOptions = {
        headers: { 'User-Agent': 'sot-for-arduino' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MILLISECONDS),
    };
    const response = await fetch(url, requestOptions);

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${url}`);
    }

    return response;
};

module.exports = {
    loadLatestCliVersion,
    downloadArchive,
    parseChecksums,
    getArchiveName,
};
