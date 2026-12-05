'use strict';

const { check, src } = require('../support/toolkit');

// Real output of "arduino-cli board list --watch --format json --log --log-level debug --log-format json"
// (1.6.0, Windows 11, Nano clone with CH340 on COM15), shortened to the lines around the discovery start
const WATCH_OUTPUT = [
    '{"level":"info","msg":"Executing `arduino-cli board list`","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"rp2040","level":"debug","msg":"Starting discovery process","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Starting discovery process","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:mdns-discovery","level":"debug","msg":"Starting discovery process","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:mdns-discovery","level":"debug","msg":"Discovery process started","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:mdns-discovery","level":"debug","msg":"Received message type: start_sync, message: OK","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Received message type: start_sync, message: OK","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"builtin:serial-discovery","level":"debug","msg":"Received message type: add, port: COM15","time":"2026-12-02T08:29:08+01:00"}',
    '{"discovery":"rp2040","level":"debug","msg":"Received message type: start_sync, message: OK","time":"2026-12-02T08:29:08+01:00"}',
    '{"level":"debug","msg":"Querying installed cores for board identification...","time":"2026-12-02T08:29:08+01:00"}',
    '{',
    '  "eventType": "add",',
    '  "port": {',
    '    "address": "COM15",',
    '    "label": "COM15",',
    '    "protocol": "serial",',
    '    "protocol_label": "Serial Port (USB)",',
    '    "properties": {',
    '      "pid": "0x7523",',
    '      "serialNumber": "",',
    '      "vid": "0x1A86"',
    '    }',
    '  }',
    '}',
    '',
].join('\r\n');


const splitIntoPieces = (text, pieceLength) => {
    const pieces = [];

    for (let start = 0; start < text.length; start += pieceLength) {
        pieces.push(text.slice(start, start + pieceLength));
    }

    return pieces;
};

// A log line and a report that are no valid JSON
const BROKEN_OUTPUT = [
    '{"level":"debug",}',
    '{',
    '  "eventType": "add",,',
    '}',
    '',
].join('\r\n');

// [case, pieces the output arrives in]
const FEED_CASES = [
    ['whole output: running only after the last of three discoveries, then the port', [WATCH_OUTPUT]],
    ['output in pieces of 7 characters: same readings', splitIntoPieces(WATCH_OUTPUT, 7)],
    ['a plain text line before: no error, same readings', ['Downloading index: done\r\n', WATCH_OUTPUT]],
    ['broken JSON before: skipped, same readings', [BROKEN_OUTPUT, WATCH_OUTPUT]],
];

const readsLogAndReports = () => {
    const { WatchOutput } = src('board/watchOutput.js');

    for (const [caseName, pieces] of FEED_CASES) {
        const readings = [];
        const output = new WatchOutput({
            onEvent: (event) => readings.push(`${event.eventType} ${event.port.address}`),
            onDiscoveriesRunning: () => readings.push('discoveries running'),
        });

        pieces.forEach((piece) => output.readText(piece));
        check(caseName, readings.join() === 'discoveries running,add COM15', readings.join());
    }
};

module.exports = [['watcher output: debug log and port reports', readsLogAndReports]];
