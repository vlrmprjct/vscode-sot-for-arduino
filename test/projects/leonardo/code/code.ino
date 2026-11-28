// Blinks the built-in LED and reports every switch on the serial monitor (USB, no adapter needed).
// A number sent from the monitor sets the interval in ms (50 … 10000), anything else is ignored.
// The Leonardo restarts its USB port on reset, the first line can be missed.

const int LED_PIN = LED_BUILTIN;
const long BAUDRATE = 115200;
const unsigned long MIN_INTERVAL_MS = 50;
const unsigned long MAX_INTERVAL_MS = 10000;
// The monitor can send without line ending, then a pause ends the input
const unsigned long INPUT_PAUSE_MS = 100;

unsigned long blinkIntervalMs = 500;
unsigned long lastToggleMs = 0;
bool isLedOn = false;

unsigned long inputValue = 0;
unsigned long lastInputMs = 0;
bool hasInput = false;
bool isInputValid = true;

void setup() {
    pinMode(LED_PIN, OUTPUT);
    Serial.begin(BAUDRATE);
    reportInterval();
}

void loop() {
    readInput();
    blink();
}

void blink() {
    unsigned long now = millis();

    if (now - lastToggleMs < blinkIntervalMs) {
        return;
    }

    lastToggleMs = now;
    isLedOn = !isLedOn;
    digitalWrite(LED_PIN, isLedOn ? HIGH : LOW);
    Serial.println(isLedOn ? F("LED on") : F("LED off"));
}

void readInput() {
    while (Serial.available() > 0) {
        readCharacter(Serial.read());
    }

    bool isPaused = hasInput && millis() - lastInputMs >= INPUT_PAUSE_MS;

    if (isPaused) {
        finishInput();
    }
}

void readCharacter(char character) {
    lastInputMs = millis();

    if (character == '\r' || character == '\n') {
        finishInput();
        return;
    }

    if (character == ' ') {
        return;
    }

    hasInput = true;

    if (!isDigit(character)) {
        isInputValid = false;
        return;
    }

    // Stops growing above the maximum, so a long number cannot overflow
    if (inputValue <= MAX_INTERVAL_MS) {
        inputValue = inputValue * 10 + (character - '0');
    }
}

void finishInput() {
    if (hasInput) {
        applyInput();
    }

    inputValue = 0;
    hasInput = false;
    isInputValid = true;
}

void applyInput() {
    bool isInRange = inputValue >= MIN_INTERVAL_MS && inputValue <= MAX_INTERVAL_MS;

    if (!isInputValid || !isInRange) {
        Serial.println(F("Ignored, expected a number of ms (50 … 10000)"));
        return;
    }

    blinkIntervalMs = inputValue;
    reportInterval();
}

void reportInterval() {
    Serial.print(F("Blink interval: "));
    Serial.print(blinkIntervalMs);
    Serial.println(F(" ms"));
}
