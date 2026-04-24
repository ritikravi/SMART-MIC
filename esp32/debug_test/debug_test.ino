/**
 * ESP32 DEBUG TEST — LectureAI
 * Upload this to ESP32, open Serial Monitor at 115200
 * It tests: WiFi → Server ping → I2S mic → Audio chunk send
 * 
 * Paste the Serial Monitor output to debug issues
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include "driver/i2s.h"

// ── YOUR CREDENTIALS ─────────────────────────────────────────
const char* ssid      = "Bila";
const char* password  = "crysta2334";
const char* serverUrl = "http://10.170.54.91:3000";
const char* apiKey    = "esp32-secret-key-change-me";

// ── I2S PINS ──────────────────────────────────────────────────
#define I2S_WS   25
#define I2S_SCK  32
#define I2S_SD   33
#define I2S_PORT I2S_NUM_0
#define SAMPLE_RATE 16000

bool wifiOK  = false;
bool i2sOK   = false;
bool serverOK = false;

// ─────────────────────────────────────────────────────────────

void testWiFi() {
  Serial.println("\n=============================");
  Serial.println("TEST 1: WiFi Connection");
  Serial.println("=============================");
  Serial.print("Connecting to: "); Serial.println(ssid);
  WiFi.begin(ssid, password);
  int tries = 0;
  while (WiFi.status() != WL_CONNECTED && tries < 20) {
    delay(500); Serial.print("."); tries++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✅ WiFi CONNECTED");
    Serial.print("   IP Address : "); Serial.println(WiFi.localIP());
    Serial.print("   Signal (RSSI): "); Serial.print(WiFi.RSSI()); Serial.println(" dBm");
    wifiOK = true;
  } else {
    Serial.println("\n❌ WiFi FAILED");
    Serial.println("   Check: SSID spelling, password, router on same network");
  }
}

void testServer() {
  Serial.println("\n=============================");
  Serial.println("TEST 2: Server Reachability");
  Serial.println("=============================");
  if (!wifiOK) { Serial.println("⏭️  Skipped (WiFi failed)"); return; }

  Serial.print("Pinging: "); Serial.println(serverUrl);
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/device/ping");
  http.addHeader("X-Api-Key", apiKey);
  http.setTimeout(5000);
  int code = http.POST("");
  if (code == 200) {
    Serial.println("✅ Server REACHABLE");
    Serial.print("   Response: "); Serial.println(http.getString());
    serverOK = true;
  } else if (code < 0) {
    Serial.println("❌ Server UNREACHABLE");
    Serial.println("   Check: Is node server.js running on your PC?");
    Serial.print("   Error code: "); Serial.println(code);
    Serial.println("   Make sure PC and ESP32 are on same WiFi (Bila)");
  } else {
    Serial.print("⚠️  Server responded HTTP "); Serial.println(code);
    serverOK = true;
  }
  http.end();
}

void testI2S() {
  Serial.println("\n=============================");
  Serial.println("TEST 3: I2S Microphone (INMP441)");
  Serial.println("=============================");

  // Try multiple common pin combinations
  struct PinSet { int ws, sck, sd; const char* label; };
  PinSet pinSets[] = {
    {25, 26, 32, "WS=25 SCK=26 SD=32"},  // YOUR ACTUAL WIRING
    {25, 32, 33, "WS=25 SCK=32 SD=33"},
    {15, 14, 32, "WS=15 SCK=14 SD=32"},
    {22, 26, 34, "WS=22 SCK=26 SD=34"},
    {25, 26, 33, "WS=25 SCK=26 SD=33"},
    {25, 32, 34, "WS=25 SCK=32 SD=34"},
  };

  for (int p = 0; p < 6; p++) {
    i2s_driver_uninstall(I2S_PORT);
    delay(100);

    i2s_config_t cfg = {
      .mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
      .sample_rate          = SAMPLE_RATE,
      .bits_per_sample      = I2S_BITS_PER_SAMPLE_32BIT,
      .channel_format       = I2S_CHANNEL_FMT_ONLY_LEFT,
      .communication_format = I2S_COMM_FORMAT_STAND_I2S,
      .intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1,
      .dma_buf_count        = 4,
      .dma_buf_len          = 64,
      .use_apll             = false
    };
    i2s_pin_config_t pins = {
      .bck_io_num   = pinSets[p].sck,
      .ws_io_num    = pinSets[p].ws,
      .data_out_num = I2S_PIN_NO_CHANGE,
      .data_in_num  = pinSets[p].sd
    };

    i2s_driver_install(I2S_PORT, &cfg, 0, NULL);
    i2s_set_pin(I2S_PORT, &pins);
    i2s_start(I2S_PORT);

    Serial.printf("Testing: %s ... ", pinSets[p].label);

    int32_t buf[32];
    size_t bytesRead;
    int32_t maxVal = 0;
    unsigned long t = millis();
    int totalSamples = 0;

    while (millis() - t < 500) {
      i2s_read(I2S_PORT, buf, sizeof(buf), &bytesRead, 50);
      int n = bytesRead / sizeof(int32_t);
      for (int i = 0; i < n; i++) {
        int32_t v = abs(buf[i] >> 16);
        if (v > maxVal) maxVal = v;
        totalSamples++;
      }
    }

    Serial.printf("max=%d samples=%d", maxVal, totalSamples);
    if (maxVal > 50) {
      Serial.println(" ✅ SIGNAL FOUND!");
      Serial.printf("   >>> USE THESE PINS: %s <<<\n", pinSets[p].label);
      i2sOK = true;
      return; // found working pins
    } else {
      Serial.println(" ❌ no signal");
    }
  }

  Serial.println("\n❌ No working pin combination found");
  Serial.println("   Check physical wiring:");
  Serial.println("   VCC → 3.3V (NOT 5V)");
  Serial.println("   GND → GND");
  Serial.println("   L/R → GND");
  Serial.println("   Then tell me your exact wiring");
}

void testChunkSend() {
  Serial.println("\n=============================");
  Serial.println("TEST 4: Send Audio Chunk to Server");
  Serial.println("=============================");
  if (!serverOK) { Serial.println("⏭️  Skipped (server unreachable)"); return; }
  if (!i2sOK)    { Serial.println("⏭️  Skipped (I2S failed)"); return; }

  Serial.println("Recording 2 seconds and sending to server...");

  int32_t raw[64];
  size_t bytesRead;
  int16_t chunk[SAMPLE_RATE * 2]; // 2 seconds
  uint32_t got = 0;
  unsigned long start = millis();

  while (millis() - start < 2000) {
    i2s_read(I2S_PORT, raw, sizeof(raw), &bytesRead, 100);
    int n = bytesRead / sizeof(int32_t);
    for (int i = 0; i < n && got < SAMPLE_RATE*2; i++) {
      chunk[got++] = (int16_t)(raw[i] >> 16);
    }
  }

  Serial.print("   Recorded samples: "); Serial.println(got);
  Serial.print("   Sending "); Serial.print(got * 2); Serial.println(" bytes...");

  String sid = "debug_" + String(millis());
  HTTPClient http;
  http.begin(String(serverUrl) + "/api/audio?streamId=" + sid + "&final=true");
  http.setTimeout(10000);
  http.addHeader("Content-Type", "application/octet-stream");
  http.addHeader("X-Api-Key", apiKey);
  http.addHeader("X-Stream-Id", sid);
  http.addHeader("X-Stream-Final", "true");

  int code = http.POST((uint8_t*)chunk, got * 2);
  if (code == 200) {
    Serial.println("✅ Chunk sent successfully!");
    Serial.print("   Server response: "); Serial.println(http.getString());
  } else {
    Serial.print("❌ Chunk send failed HTTP "); Serial.println(code);
    Serial.print("   Response: "); Serial.println(http.getString());
  }
  http.end();
}

void printSummary() {
  Serial.println("\n=============================");
  Serial.println("SUMMARY");
  Serial.println("=============================");
  Serial.print("WiFi   : "); Serial.println(wifiOK   ? "✅ OK" : "❌ FAIL");
  Serial.print("Server : "); Serial.println(serverOK ? "✅ OK" : "❌ FAIL");
  Serial.print("I2S Mic: "); Serial.println(i2sOK    ? "✅ OK" : "❌ FAIL");
  Serial.println("=============================");
  if (wifiOK && serverOK && i2sOK) {
    Serial.println("🎉 ALL TESTS PASSED — flash smart_mic.ino");
  } else {
    Serial.println("⚠️  Fix the failed tests above then retry");
  }
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n🔧 LectureAI ESP32 Debug Test");
  Serial.println("================================");
  testWiFi();
  testServer();
  testI2S();
  testChunkSend();
  printSummary();
}

void loop() {
  // Nothing — all tests run once in setup
  delay(10000);
}
