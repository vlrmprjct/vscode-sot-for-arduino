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


const createOutput = () => {
    const readings = [];
    const { WatchOutput } = src('board/watchOutput.js');
    const output = new WatchOutput({
        onEvent: (event) => readings.push(`${event.eventType} ${event.port.address}`),
        onDiscoveriesRunning: () => readings.push('discoveries running'),
    });

    return {
        output,
        readings,
    };
};

const readsLogAndReports = () => {
    const { output, readings } = createOutput();

    output.readText(WATCH_OUTPUT);

    const expectedReadings = [
        'discoveries running',
        'add COM15',
    ];

    check(
        'debug log and report: running only after the last of three discoveries, then the port',
        readings.join() === expectedReadings.join(),
        readings.join(),
    );
};

const readsPiecesOfAnyLength = () => {
    const { output, readings } = createOutput();
    const pieceLength = 7;

    for (let start = 0; start < WATCH_OUTPUT.length; start += pieceLength) {
        output.readText(WATCH_OUTPUT.slice(start, start + pieceLength));
    }

    const isSameReading = readings.join() === 'discoveries running,add COM15';

    check('output in pieces of 7 characters: same readings', isSameReading, readings.join());
};

const ignoresOtherText = () => {
    const { output, readings } = createOutput();

    output.readText('Downloading index: package_index.tar.bz2 downloaded\r\n');
    output.readText(WATCH_OUTPUT);

    check('a plain text line before: no error, same readings', readings.join() === 'discoveries running,add COM15');
};

module.exports = [
    ['watcher output: debug log and port reports', readsLogAndReports],
    ['watcher output in pieces', readsPiecesOfAnyLength],
    ['watcher output with plain text', ignoresOtherText],
];
