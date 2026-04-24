// ============================================================
// smart_mic_s3.ino — ESP32-S3 + INMP441 Smart Classroom Mic
//
// This version is specifically written for ESP32-S2 and ESP32-S3
// boards using the modern I2S Standard API (ESP-IDF v5 / Arduino 3.x).
//
// Wiring:
//   INMP441 SD  → GPIO9   (I2S data in)
//   INMP441 SCK → GPIO10  (I2S bit clock)
//   INMP441 WS  → GPIO11  (I2S word select / LRCLK)
//   INMP441 L/R → GND     (selects LEFT channel)
//   INMP441 VCC → 3.3V
//   INMP441 GND → GND
// ============================================================

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <driver/i2s_std.h>

// ── WiFi Credentials ─────────────────────────────────────────
#define WIFI_SSID      "YOUR_WIFI_SSID"
#define WIFI_PASSWORD  "YOUR_WIFI_PASSWORD"

// ── Server Configuration ──────────────────────────────────────
#define SERVER_URL     "http://192.168.1.100:3000"
#define UPLOAD_PATH    "/api/upload-audio"
#define PING_PATH      "/api/device/ping"
#define API_SECRET     "esp32-secret-key-change-me"

// ── Recording Configuration ───────────────────────────────────
#define RECORD_SECONDS      30        // Duration of each recording
#define UPLOAD_INTERVAL_MS  30000     // Upload every 30 seconds
#define PING_INTERVAL_MS    15000     // Tell server "I'm alive" every 15s

// S3 boards frequently have PSRAM, allowing 16kHz
#if defined(BOARD_HAS_PSRAM) || defined(CONFIG_SPIRAM_SUPPORT)
  #define SAMPLE_RATE   16000
#else
  #define SAMPLE_RATE   8000
#endif

#define BITS_PER_SAMPLE  16
#define NUM_CHANNELS     1

// ── S3 I2S Pin Definitions ────────────────────────────────────
// S3 puts I2S anywhere, but these are safe defaults (avoid strapping pins)
#define I2S_BCLK_PIN     10   // SCK
#define I2S_WS_PIN       11   // WS (LRCLK)
#define I2S_SD_PIN       9    // SD (data in)

i2s_chan_handle_t rx_handle = NULL;

// ── WAV Header ────────────────────────────────────────────────
typedef struct __attribute__((packed)) {
    char     riff[4];
    uint32_t fileSize;
    char     wave[4];
    char     fmt[4];
    uint32_t fmtSize;
    uint16_t audioFormat;
    uint16_t numChannels;
    uint32_t sampleRate;
    uint32_t byteRate;
    uint16_t blockAlign;
    uint16_t bitsPerSample;
    char     data[4];
    uint32_t dataSize;
} WavHeader;

static uint8_t* wavBuffer    = nullptr;
static size_t   wavBufferLen = 0;

void buildWavHeader(WavHeader* h, uint32_t numSamples) {
    uint32_t dataSize = numSamples * NUM_CHANNELS * (BITS_PER_SAMPLE / 8);
    memcpy(h->riff, "RIFF", 4);
    h->fileSize     = 36 + dataSize;
    memcpy(h->wave, "WAVE", 4);
    memcpy(h->fmt,  "fmt ", 4);
    h->fmtSize      = 16;
    h->audioFormat  = 1;
    h->numChannels  = NUM_CHANNELS;
    h->sampleRate   = SAMPLE_RATE;
    h->bitsPerSample= BITS_PER_SAMPLE;
    h->byteRate     = SAMPLE_RATE * NUM_CHANNELS * (BITS_PER_SAMPLE / 8);
    h->blockAlign   = NUM_CHANNELS * (BITS_PER_SAMPLE / 8);
    memcpy(h->data, "data", 4);
    h->dataSize     = dataSize;
}

bool initI2S() {
    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_AUTO, I2S_ROLE_MASTER);
    if (i2s_new_channel(&chan_cfg, NULL, &rx_handle) != ESP_OK) {
        Serial.println("❌ I2S channel creation failed");
        return false;
    }

    i2s_std_config_t std_cfg = {
        .clk_cfg  = I2S_STD_CLK_DEFAULT_CONFIG(SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = (gpio_num_t)I2S_BCLK_PIN,
            .ws   = (gpio_num_t)I2S_WS_PIN,
            .dout = I2S_GPIO_UNUSED,
            .din  = (gpio_num_t)I2S_SD_PIN,
            .invert_flags = {
                .mclk_inv = false,
                .bclk_inv = false,
                .ws_inv   = false,
            },
        },
    };
    // INMP441 uses left channel
    std_cfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;

    if (i2s_channel_init_std_mode(rx_handle, &std_cfg) != ESP_OK) {
        Serial.println("❌ I2S std mode config failed");
        return false;
    }
    if (i2s_channel_enable(rx_handle) != ESP_OK) {
        Serial.println("❌ I2S rx enable failed");
        return false;
    }

    Serial.printf("✅ S3 I2S ready at %d Hz\n", SAMPLE_RATE);
    return true;
}

void ensureWiFi() {
    if (WiFi.status() == WL_CONNECTED) return;
    Serial.print("📶 Connecting to WiFi");
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
    Serial.printf("\n✅ Connected: %s\n", WiFi.localIP().toString().c_str());
}

void sendPing() {
    if (WiFi.status() != WL_CONNECTED) return;
    HTTPClient http;
    String url = String(SERVER_URL) + PING_PATH;
    http.begin(url);
    int code = http.POST("");
    http.end();
}

uint32_t recordAudio() {
    uint32_t totalSamples = SAMPLE_RATE * RECORD_SECONDS;
    uint32_t totalBytes   = totalSamples * (BITS_PER_SAMPLE / 8);
    uint32_t wavSize      = sizeof(WavHeader) + totalBytes;

    if (wavBuffer) {
        #if defined(BOARD_HAS_PSRAM) || defined(CONFIG_SPIRAM_SUPPORT)
        heap_caps_free(wavBuffer);
        #else
        free(wavBuffer);
        #endif
        wavBuffer = nullptr;
    }

    #if defined(BOARD_HAS_PSRAM) || defined(CONFIG_SPIRAM_SUPPORT)
    wavBuffer = (uint8_t*)heap_caps_malloc(wavSize, MALLOC_CAP_SPIRAM);
    #else
    wavBuffer = (uint8_t*)malloc(wavSize);
    #endif

    if (!wavBuffer) {
        Serial.println("❌ Could not allocate S3 audio buffer");
        return 0;
    }

    WavHeader* hdr = (WavHeader*)wavBuffer;
    buildWavHeader(hdr, totalSamples);

    uint8_t* pcmDst     = wavBuffer + sizeof(WavHeader);
    uint32_t samplesGot = 0;
    int32_t  i2sBuf[512];
    size_t   bytesRead  = 0;

    Serial.printf("🎙️ Recording %d seconds...\n", RECORD_SECONDS);
    unsigned long recStart = millis();

    while (samplesGot < totalSamples) {
        uint32_t remaining  = totalSamples - samplesGot;
        uint32_t chunkSamps = min((uint32_t)512, remaining);

        esp_err_t ret = i2s_channel_read(rx_handle, i2sBuf, chunkSamps * sizeof(int32_t), &bytesRead, 1000);
        if (ret != ESP_OK) break;

        uint32_t gotSamps = bytesRead / sizeof(int32_t);
        int16_t* dst16 = (int16_t*)pcmDst + samplesGot;
        
        // 32-bit to 16-bit
        for (uint32_t i = 0; i < gotSamps; i++) {
            dst16[i] = (int16_t)(i2sBuf[i] >> 16);
        }
        samplesGot += gotSamps;
        
        // Ping every ~15s while recording to keep Dash UI green
        static unsigned long lastPingRec = 0;
        if (millis() - lastPingRec > PING_INTERVAL_MS) {
            sendPing();
            lastPingRec = millis();
        }
    }

    unsigned long elapsed = millis() - recStart;
    Serial.printf("✅ Recorded %u samples in %lu ms\n", samplesGot, elapsed);
    buildWavHeader(hdr, samplesGot);
    wavBufferLen = sizeof(WavHeader) + samplesGot * 2;
    return samplesGot;
}

bool uploadAudio(uint32_t samplesRecorded) {
    if (!wavBuffer || samplesRecorded == 0) return false;
    ensureWiFi();

    HTTPClient http;
    String url = String(SERVER_URL) + UPLOAD_PATH;
    Serial.printf("📤 Uploading %u bytes to %s\n", (unsigned)wavBufferLen, url.c_str());

    http.begin(url);
    http.setTimeout(30000);

    String boundary = "----ESP32S3BoundaryABC";
    String contentType = "multipart/form-data; boundary=" + boundary;
    unsigned long ts = millis() / 1000;
    String lectureTitle = "S3 Classroom Recording — " + String(ts) + "s";

    String partTitle = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\n" + lectureTitle + "\r\n";
    String partSource = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"source\"\r\n\r\nesp32-s3\r\n";
    String fileHeader = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"audioFile\"; filename=\"s3.wav\"\r\nContent-Type: audio/wav\r\n\r\n";
    String closing = "\r\n--" + boundary + "--\r\n";

    size_t totalLen = partTitle.length() + partSource.length() + fileHeader.length() + wavBufferLen + closing.length();

    http.addHeader("Content-Type", contentType);
    http.addHeader("Content-Length", String(totalLen));
    http.addHeader("X-Api-Key", API_SECRET);

    uint8_t* body = nullptr;
    #if defined(BOARD_HAS_PSRAM) || defined(CONFIG_SPIRAM_SUPPORT)
    body = (uint8_t*)heap_caps_malloc(totalLen, MALLOC_CAP_SPIRAM);
    #else
    body = (uint8_t*)malloc(totalLen);
    #endif

    if (!body) {
        Serial.println("❌ POST body buffer alloc failed");
        http.end();
        return false;
    }

    size_t offset = 0;
    auto copyStr = [&](const String& s) { memcpy(body + offset, s.c_str(), s.length()); offset += s.length(); };
    copyStr(partTitle); copyStr(partSource); copyStr(fileHeader);
    memcpy(body + offset, wavBuffer, wavBufferLen); offset += wavBufferLen;
    copyStr(closing);

    int httpCode = http.POST(body, totalLen);
    free(body);

    if (httpCode == 200 || httpCode == 201) {
        Serial.printf("✅ Upload OK (HTTP %d)\n", httpCode);
        http.end(); return true;
    } else {
        Serial.printf("❌ Upload failed (HTTP %d): %s\n", httpCode, http.getString().c_str());
        http.end(); return false;
    }
}

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n🎙️ Smart Mic (ESP32-S3 Version)");
    ensureWiFi();
    initI2S();
}

void loop() {
    static unsigned long lastUpload = 0;
    static unsigned long lastPing = 0;
    unsigned long now = millis();

    if (now - lastPing >= PING_INTERVAL_MS) {
        lastPing = now;
        sendPing(); // Keep dashboard UI showing "Online"
    }

    if (now - lastUpload >= UPLOAD_INTERVAL_MS) {
        lastUpload = now;
        uint32_t samples = recordAudio();
        if (samples > 0) uploadAudio(samples);
    }
}
