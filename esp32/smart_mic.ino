#include <WiFi.h>
#include <HTTPClient.h>
#include <driver/i2s.h>
#include <WiFiManager.h>
#include <Preferences.h>

// ── Default Configuration ──────────────────────────────────────
char server_url[60] = "http://192.168.1.5:3000";

// ── I2S Pin Mapping (INMP441) ───────────────────────────────────
#define I2S_WS_PIN   15
#define I2S_SCK_PIN  14
#define I2S_SD_PIN   32
#define I2S_PORT     I2S_NUM_0

// ── Audio Settings ──────────────────────────────────────────────
#define SAMPLE_RATE    16000
#define SAMPLE_BUFFER  1024

// ── State ───────────────────────────────────────────────────────
String        streamId      = "esp32_smart_mic";
bool          isRecording   = false;
unsigned long lastPing      = 0;
unsigned long pingInterval  = 3000;
Preferences   preferences;

// ── I2S Setup ───────────────────────────────────────────────────
void setupI2S() {
    i2s_config_t i2s_config = {
        .mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
        .sample_rate          = SAMPLE_RATE,
        .bits_per_sample      = I2S_BITS_PER_SAMPLE_32BIT,
        .channel_format       = I2S_CHANNEL_FMT_ONLY_LEFT,
        .communication_format = I2S_COMM_FORMAT_STAND_I2S,
        .intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1,
        .dma_buf_count        = 8,
        .dma_buf_len          = 512,
        .use_apll             = false,
        .tx_desc_auto_clear   = false,
        .fixed_mclk           = 0,
    };
    i2s_pin_config_t pin_config = {
        .bck_io_num   = I2S_SCK_PIN,
        .ws_io_num    = I2S_WS_PIN,
        .data_out_num = -1,
        .data_in_num  = I2S_SD_PIN,
    };
    i2s_driver_install(I2S_PORT, &i2s_config, 0, NULL);
    i2s_set_pin(I2S_PORT, &pin_config);
    i2s_zero_dma_buffer(I2S_PORT);
}

// ── Forward Declaration ─────────────────────────────────────────
void sendFinalChunk();

// ── Process server command from JSON response ───────────────────
void processCommand(String json) {
    if (json.length() == 0) return;
    if (json.indexOf("\"command\":\"start\"") > -1 && !isRecording) {
        Serial.println(">>> START Recording");
        isRecording = true;
        i2s_zero_dma_buffer(I2S_PORT);
    } else if (json.indexOf("\"command\":\"stop\"") > -1 && isRecording) {
        Serial.println(">>> STOP Recording");
        isRecording = false;
        sendFinalChunk();
    }
}

// ── Ping server every 3s to stay Online & get commands ─────────
void pingServer() {
    if (WiFi.status() != WL_CONNECTED) return;
    HTTPClient http;
    http.begin(String(server_url) + "/api/device/ping");
    http.addHeader("Content-Type", "application/json");
    int code = http.POST("{}");
    if (code == 200) processCommand(http.getString());
    http.end();
    lastPing = millis();
}

// ── Send x-stream-final to finalize WAV on server ──────────────
void sendFinalChunk() {
    if (WiFi.status() != WL_CONNECTED) return;
    HTTPClient http;
    http.begin(String(server_url) + "/api/audio");
    http.addHeader("Content-Type", "application/octet-stream");
    http.addHeader("x-stream-id", streamId);
    http.addHeader("x-stream-final", "true");
    int code = http.POST((uint8_t*)NULL, 0);
    Serial.printf("Final chunk sent → HTTP %d\n", code);
    http.end();
}

// ── Send audio chunk to server ──────────────────────────────────
void sendAudioChunk(int32_t* rawBuf, size_t bytesRead) {
    if (WiFi.status() != WL_CONNECTED) return;
    size_t count = bytesRead / sizeof(int32_t);
    int16_t outBuf[count];
    for (size_t i = 0; i < count; i++) {
        outBuf[i] = (int16_t)(rawBuf[i] >> 14);
    }
    HTTPClient http;
    http.begin(String(server_url) + "/api/audio");
    http.addHeader("Content-Type", "application/octet-stream");
    http.addHeader("x-stream-id", streamId);
    int code = http.POST((uint8_t*)outBuf, count * sizeof(int16_t));
    if (code == 200) processCommand(http.getString());
    http.end();
}

// Callback when parameters are saved in WiFiManager
bool shouldSaveConfig = false;
void saveConfigCallback() {
  Serial.println("WiFiManager saved settings!");
  shouldSaveConfig = true;
}

// ── Setup ───────────────────────────────────────────────────────
void setup() {
    Serial.begin(115200);

    // Load saved Server URL from memory
    preferences.begin("smart_mic", false);
    String saved_url = preferences.getString("server_url", "http://192.168.1.5:3000");
    saved_url.toCharArray(server_url, 60);

    WiFiManager wm;
    wm.setSaveConfigCallback(saveConfigCallback);
    
    // Add custom parameter for Server URL
    WiFiManagerParameter custom_server_url("server", "Server URL (http://192.168.1.5:3000)", server_url, 60);
    wm.addParameter(&custom_server_url);

    if (!wm.autoConnect("SmartMic_Setup", "12345678")) {
        Serial.println("Failed to connect or hit timeout");
        delay(3000);
        ESP.restart();
    }

    // Save the newly entered Server URL permanently if changed
    if (shouldSaveConfig) {
        strcpy(server_url, custom_server_url.getValue());
        preferences.putString("server_url", String(server_url));
        Serial.println("Saved new Server URL to memory.");
    }

    Serial.println("\nWiFi connected!");
    Serial.print("IP: ");
    Serial.println(WiFi.localIP());
    Serial.print("Server URL configured to: ");
    Serial.println(server_url);

    setupI2S();
    Serial.println("Smart Mic Ready. Waiting for commands...");
    pingServer(); 
}

// ── Loop ────────────────────────────────────────────────────────
void loop() {
    if (!isRecording) {
        if (millis() - lastPing > pingInterval) pingServer();
        delay(100);
        return;
    }
    int32_t rawBuf[SAMPLE_BUFFER];
    size_t bytesRead;
    i2s_read(I2S_PORT, rawBuf, sizeof(rawBuf), &bytesRead, portMAX_DELAY);
    if (bytesRead > 0) sendAudioChunk(rawBuf, bytesRead);
}
