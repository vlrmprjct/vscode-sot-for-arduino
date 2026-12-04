'use strict';

// arduino-cli writes its debug log into the same output, one JSON object per line
const LOG_LINE = /^\{".*\}$/;
// Only the debug log tells when the discoveries are running, the reports of connected ports follow within milliseconds
const DISCOVERY_STARTED = 'Starting discovery process';
const DISCOVERY_RUNNING = 'Received message type: start_sync, message: OK';
const EVENT_START = '{';
const EVENT_END = '}';

// A broken piece of output is skipped, the reports after it still count
const parseOrSkip = (text) => {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
};

// Reads "arduino-cli board list --watch" with "--log --log-format json": port reports and the start of the discoveries
class WatchOutput {
    constructor({ onEvent, onDiscoveriesRunning }) {
        this.onEvent = onEvent;
        this.onDiscoveriesRunning = onDiscoveriesRunning;
        this.incompleteLine = '';
        this.eventLines = [];
        this.startedCount = 0;
        this.runningCount = 0;
    }

    readText = (text) => {
        const lines = `${this.incompleteLine}${text}`.split(/\r?\n/);

        this.incompleteLine = lines.pop();

        for (const line of lines) {
            this.readLine(line);
        }
    };

    readLine(line) {
        if (LOG_LINE.test(line)) {
            this.readLogEntry(parseOrSkip(line) ?? {});
            return;
        }

        const isInEvent = line === EVENT_START || this.eventLines.length > 0;

        if (!isInEvent) {
            return;
        }

        this.eventLines.push(line);

        if (line !== EVENT_END) {
            return;
        }

        const event = parseOrSkip(this.eventLines.join('\n'));

        this.eventLines = [];

        if (event) {
            this.onEvent(event);
        }
    }

    readLogEntry({ msg: message }) {
        const countDiscovery = {
            [DISCOVERY_STARTED]: () => {
                this.startedCount += 1;
            },
            [DISCOVERY_RUNNING]: () => {
                this.runningCount += 1;
            },
        };

        countDiscovery[message]?.();

        const areAllRunning = message === DISCOVERY_RUNNING && this.runningCount === this.startedCount;

        if (areAllRunning) {
            this.onDiscoveriesRunning();
        }
    }
}

module.exports = {
    WatchOutput,
};
