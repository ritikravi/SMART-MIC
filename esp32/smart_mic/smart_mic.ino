/**
 * ESP32 Smart Mic — LectureAI (Real-time Streaming)
 * INMP441 mic  → I2S_NUM_0 (RX) → streams PCM chunks → server → AI
 * MAX98357A amp → I2S_NUM_1 (TX) → plays confirmation tones via speaker
 *
 * ── INMP441 Wiring (UNCHANGED from working version) ──────────
 *   VCC → 3.3V
 *   GND → GND
 *   SD  → GPIO 33  (data in)
 *   SCK → GPIO 32  (bit clock)
 *   WS  → GPIO 25  (word select)
 *   L/R → GND      (mono left)
 *
 * ── MAX98357A Wiring ──────────────────────────────────────────
 *   VIN  → 5V
 *   GND  → GND
 *   BCLK → GPIO 21
 *   LRC  → GPIO 22
 *   DIN  → GPIO 23
 *   GAIN → GND  (15dB)
 *   Speaker → SPK+ / SPK-
 *
 * ── Buttons ───────────────────────────────────────────────────
 *   START → GPIO 14  (INPUT_PULLUP, active LOW)
 *   STOP  → GPIO 12  (INPUT_PULLUP, active LOW)
 *
 * ── RGB LED (common cathode) ──────────────────────────────────
 *   R → GPIO 27 | G → GPIO 16 | B → GPIO 17
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include "driver/i2s.h"
#include <math.h>

// ── CREDENTIALS ───────────────────────────────────────────────
const char* ssid      = "Bila";
const char* password  = "crysta2334";
const char* serverUrl = "http://10.170.54.91:3000";
const char* apiKey    = "esp32-secret-key-change-me";

// ── MIC PINS — exactly as working original ────────────────────
#define I2S_WS   25   // INMP441 WS
#define I2S_SCK  32   // INMP441 SCK
#define I2S_SD   33   // INMP441 SD (data)
#define MIC_PORT I2S_NUM_0

// ── SPEAKER PINS (MAX98357A) ──────────────────────────────────
#define SPK_BCLK 21
#define SPK_LRC  22
#define SPK_DIN  23   // DIN/SD → GPIO 23
#define SPK_PORT I2S_NUM_1

// ── POTENTIOMETER (volume control) ───────────────────────────
#define POT_PIN  34   // GPIO 34 — ADC1_CH6, input only

// ── BUTTONS ───────────────────────────────────────────────────
#define START_BTN 14
#define STOP_BTN  12

// ── RGB LED ───────────────────────────────────────────────────
#define LED_R 27
#define LED_G 16
#define LED_B 17

// ── AUDIO CONFIG ──────────────────────────────────────────────
#define SAMPLE_RATE   16000
#define CHUNK_SECS    1
#define CHUNK_SAMPLES (SAMPLE_RATE * CHUNK_SECS)
#define CHUNK_BYTES   (CHUNK_SAMPLES * 2)

// ── STATE ─────────────────────────────────────────────────────
bool   isRecording = false;
String streamId    = "";
bool   speakerReady = false;

// ═════════════════════════════════════════════════════════════
// LED
// ═════════════════════════════════════════════════════════════
void setLED(bool r, bool g, bool b) {
  digitalWrite(LED_R, r ? LOW : HIGH);
  digitalWrite(LED_G, g ? LOW : HIGH);
  digitalWrite(LED_B, b ? LOW : HIGH);
}

// ═════════════════════════════════════════════════════════════
// Mic I2S — identical config to the working original
// ═════════════════════════════════════════════════════════════
void setupI2S() {
  i2s_config_t cfg = {
    .mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
    .sample_rate          = SAMPLE_RATE,
    .bits_per_sample      = I2S_BITS_PER_SAMPLE_32BIT,
    .channel_format       = I2S_CHANNEL_FMT_ONLY_LEFT,
    .communication_format = (i2s_comm_format_t)(I2S_COMM_FORMAT_STAND_I2S),
    .intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count        = 8,
    .dma_buf_len          = 1024,
    .use_apll             = false,
    .tx_desc_auto_clear   = false,
    .fixed_mclk           = 0
  };
  i2s_pin_config_t pins = {
    .bck_io_num   = I2S_SCK,
    .ws_io_num    = I2S_WS,
    .data_out_num = I2S_PIN_NO_CHANGE,
    .data_in_num  = I2S_SD
  };
  i2s_driver_install(MIC_PORT, &cfg, 0, NULL);
  i2s_set_pin(MIC_PORT, &pins);
  i2s_zero_dma_buffer(MIC_PORT);
  i2s_start(MIC_PORT);
  Serial.println("✅ Mic I2S ready (WS=25 SCK=32 SD=33)");
}

// ═════════════════════════════════════════════════════════════
// Speaker I2S — separate port, only init if pins are free
// ═════════════════════════════════════════════════════════════
void setupSpeaker() {
  i2s_config_t cfg = {
    .mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX),
    .sample_rate          = SAMPLE_RATE,
    .bits_per_sample      = I2S_BITS_PER_SAMPLE_16BIT,
    .channel_format       = I2S_CHANNEL_FMT_RIGHT_LEFT,
    .communication_format = (i2s_comm_format_t)(I2S_COMM_FORMAT_STAND_I2S),
    .intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1,
    .dma_buf_count        = 4,
    .dma_buf_len          = 256,
    .use_apll             = false,
    .tx_desc_auto_clear   = true,
    .fixed_mclk           = 0
  };
  i2s_pin_config_t pins = {
    .bck_io_num   = SPK_BCLK,
    .ws_io_num    = SPK_LRC,
    .data_out_num = SPK_DIN,
    .data_in_num  = I2S_PIN_NO_CHANGE
  };
  esp_err_t err = i2s_driver_install(SPK_PORT, &cfg, 0, NULL);
  if (err != ESP_OK) {
    Serial.printf("⚠️  Speaker I2S install failed: %d — continuing without speaker\n", err);
    speakerReady = false;
    return;
  }
  i2s_set_pin(SPK_PORT, &pins);
  i2s_zero_dma_buffer(SPK_PORT);
  speakerReady = true;
  Serial.println("✅ Speaker I2S ready (BCLK=21 LRC=22 DIN=23)");
}

// ═════════════════════════════════════════════════════════════
// Potentiometer — read normalised volume 0.0 – 1.0
// GPIO 34 is input-only, no pinMode needed (ADC1_CH6)
// ═════════════════════════════════════════════════════════════
float readVolume() {
  // Average 4 samples to reduce ADC noise
  int sum = 0;
  for (int i = 0; i < 4; i++) { sum += analogRead(POT_PIN); delay(1); }
  float v = (sum / 4.0f) / 4095.0f;   // 12-bit ADC → 0.0–1.0
  // Clamp to 0.05–0.95 so it never goes fully silent or clips
  if (v < 0.05f) v = 0.05f;
  if (v > 0.95f) v = 0.95f;
  return v;
}

// ═════════════════════════════════════════════════════════════
// Tones
// ═════════════════════════════════════════════════════════════
void playTone(int freq, int durationMs, float volume = -1.0f) {
  if (!speakerReady) return;
  // -1 means "read from pot"
  if (volume < 0.0f) volume = readVolume();
  const int totalSamples = (SAMPLE_RATE * durationMs) / 1000;
  const int bufSize = 128;
  int16_t buf[bufSize * 2];
  size_t written;
  int samplesLeft = totalSamples, phase = 0;
  while (samplesLeft > 0) {
    int n = min(bufSize, samplesLeft);
    for (int i = 0; i < n; i++) {
      int16_t s = (int16_t)(sinf(2.0f * M_PI * freq * phase / SAMPLE_RATE) * 32767.0f * volume);
      buf[i*2] = s; buf[i*2+1] = s;
      phase++;
    }
    i2s_write(SPK_PORT, buf, n * 4, &written, portMAX_DELAY);
    samplesLeft -= n;
  }
  // silence flush
  memset(buf, 0, sizeof(buf));
  i2s_write(SPK_PORT, buf, sizeof(buf), &written, portMAX_DELAY);
}

void playStartupJingle() {
  float v = readVolume();
  playTone(523, 120, v); delay(20);
  playTone(659, 120, v); delay(20);
  playTone(784, 180, v);
}
void playStartBeep() { playTone(880, 150); }   // reads pot automatically
void playStopBeep()  { float v = readVolume(); playTone(660, 100, v); delay(60); playTone(440, 150, v); }
void playErrorBeep() { playTone(220, 300); }

// ═════════════════════════════════════════════════════════════
// WiFi
// ═════════════════════════════════════════════════════════════
void connectWiFi() {
  Serial.print("📶 WiFi: ");
  setLED(1,0,0);
  WiFi.begin(ssid, password);
  int t = 0;
  while (WiFi.status() != WL_CONNECTED && t < 40) { delay(500); Serial.print("."); t++; }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✅ " + WiFi.localIP().toString());
    setLED(0,1,0);
  } else {
    Serial.println("\n❌ WiFi failed");
    setLED(1,0,0);
    playErrorBeep();
  }
}

// ═════════════════════════════════════════════════════════════
// Server comms — identical to working original
// ═════════════════════════════════════════════════════════════
void sendPing() {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient h;
  h.begin(String(serverUrl) + "/api/device/ping");
  h.addHeader("X-Api-Key", apiKey);
  h.POST(""); h.end();
}

String getServerCmd() {
  if (WiFi.status() != WL_CONNECTED) return "idle";
  HTTPClient h;
  h.begin(String(serverUrl) + "/api/device/ping");
  h.addHeader("X-Api-Key", apiKey);
  int code = h.POST("");
  String cmd = "idle";
  if (code == 200) {
    String b = h.getString();
    if      (b.indexOf("\"command\":\"start\"") != -1)          cmd = "start";
    else if (b.indexOf("\"command\":\"recording\"") != -1)      cmd = "start";
    else if (b.indexOf("\"command\":\"stop\"") != -1)           cmd = "stop";
    else if (b.indexOf("\"command\":\"finalizing\"") != -1)     cmd = "stop";
  }
  h.end();
  return cmd;
}

String sendChunk(uint8_t* data, size_t len, bool isFinal) {
  if (WiFi.status() != WL_CONNECTED) return "error";
  HTTPClient h;
  String url = String(serverUrl) + "/api/audio?streamId=" + streamId;
  if (isFinal) url += "&final=true";
  h.begin(url);
  h.setTimeout(15000);
  h.addHeader("Content-Type", "application/octet-stream");
  h.addHeader("X-Api-Key", apiKey);
  h.addHeader("X-Stream-Id", streamId);
  if (isFinal) h.addHeader("X-Stream-Final", "true");
  int code;
  if (data && len > 0) code = h.POST(data, len);
  else { uint8_t e[1]={0}; code = h.POST(e, 0); }
  String cmd = "error";
  if (code == 200) {
    String b = h.getString();
    if      (b.indexOf("\"command\":\"stop\"") != -1)       cmd = "stop";
    else if (b.indexOf("\"command\":\"finalizing\"") != -1) cmd = "stop";
    else if (b.indexOf("\"command\":\"idle\"") != -1)       cmd = "stop";
    else if (b.indexOf("\"command\":\"recording\"") != -1)  cmd = "recording";
    else cmd = "recording";
  }
  h.end();
  return cmd;
}

// ═════════════════════════════════════════════════════════════
// Audio streaming — identical logic to working original
// ═════════════════════════════════════════════════════════════
void streamAudio() {
  streamId = "esp32_" + String(millis());
  Serial.println("🔴 Streaming: " + streamId);
  setLED(0,0,1);
  playStartBeep();

  int16_t* chunk = (int16_t*)heap_caps_malloc(CHUNK_BYTES, MALLOC_CAP_8BIT);
  if (!chunk) chunk = (int16_t*)malloc(CHUNK_BYTES);
  if (!chunk) { Serial.println("❌ malloc failed"); playErrorBeep(); return; }

  int32_t raw[64];
  size_t  bytesRead;

  while (isRecording) {
    uint32_t got = 0;
    while (got < CHUNK_SAMPLES) {
      uint32_t need = min((uint32_t)64, (uint32_t)(CHUNK_SAMPLES - got));
      i2s_read(MIC_PORT, raw, need * sizeof(int32_t), &bytesRead, portMAX_DELAY);
      uint32_t n = bytesRead / sizeof(int32_t);
      for (uint32_t i = 0; i < n; i++) {
        int32_t s = raw[i] >> 11;
        if (s >  32767) s =  32767;
        if (s < -32768) s = -32768;
        chunk[got + i] = (int16_t)s;
      }
      got += n;
      if (digitalRead(STOP_BTN) == LOW) {
        Serial.println("🔘 Stop button");
        isRecording = false;
        break;
      }
    }

    bool isFinal = !isRecording;
    int32_t maxSample = 0;
    for (uint32_t i = 0; i < got; i++) { int32_t v = abs(chunk[i]); if (v > maxSample) maxSample = v; }

    String cmd = sendChunk((uint8_t*)chunk, got * 2, isFinal);
    Serial.printf("📤 %u bytes | peak=%d | cmd=%s%s\n", got*2, maxSample, cmd.c_str(), isFinal?" [FINAL]":"");

    if (cmd == "stop") { Serial.println("🛑 Server stop"); isRecording = false; }
  }

  sendChunk(nullptr, 0, true);
  free(chunk);
  playStopBeep();
  setLED(0,1,0);
  Serial.println("✅ Stream done");
}

// ═════════════════════════════════════════════════════════════
// Setup
// ═════════════════════════════════════════════════════════════
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n🎙️  LectureAI ESP32 + MAX98357A");

  pinMode(LED_R, OUTPUT); pinMode(LED_G, OUTPUT); pinMode(LED_B, OUTPUT);
  setLED(1,0,0);

  pinMode(START_BTN, INPUT_PULLUP);
  pinMode(STOP_BTN,  INPUT_PULLUP);

  // Mic FIRST — most critical
  setupI2S();

  // Speaker SECOND — on separate port, safe to fail
  setupSpeaker();

  connectWiFi();

  setLED(0,1,0);
  Serial.printf("🔊 Volume pot: %.2f (GPIO 34)\n", readVolume());
  playStartupJingle();
  Serial.println("✅ Ready — press START or use website");
}

// ═════════════════════════════════════════════════════════════
// Loop
// ═════════════════════════════════════════════════════════════
void loop() {
  if (WiFi.status() != WL_CONNECTED) { setLED(1,0,0); connectWiFi(); return; }

  static unsigned long lastPing = 0;
  if (millis() - lastPing > 5000) { sendPing(); lastPing = millis(); }

  static unsigned long lastPoll = 0;
  if (!isRecording && millis() - lastPoll > 1000) {
    String cmd = getServerCmd();
    if (cmd == "start") {
      Serial.println("▶️  Server START");
      isRecording = true;
      streamAudio();
      isRecording = false;
    }
    lastPoll = millis();
  }

  if (!isRecording && digitalRead(START_BTN) == LOW) {
    delay(50);
    if (digitalRead(START_BTN) == LOW) {
      Serial.println("🔘 START button");
      isRecording = true;
      streamAudio();
      isRecording = false;
      delay(1000);
    }
  }

  delay(100);
}
