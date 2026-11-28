// Blinks the debug LED of the ATtiny85 adapter: LED with 220 Ω resistor on MOSI = PB0 (pin 5).
// Upload with "Arduino as ISP", "Burn bootloader" first sets the 8 MHz clock,
// without it the chip runs at 1 MHz and the LED blinks 8 times slower.

const int LED_PIN = 0;
const unsigned long BLINK_INTERVAL_MS = 500;

void setup() {
    pinMode(LED_PIN, OUTPUT);
}

void loop() {
    digitalWrite(LED_PIN, HIGH);
    delay(BLINK_INTERVAL_MS);
    digitalWrite(LED_PIN, LOW);
    delay(BLINK_INTERVAL_MS);
}
