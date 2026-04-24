# 🎙️ LectureAI — AI-Powered Lecture Assistant

> Record a lecture. Get a full AI breakdown in seconds — transcript, summary, flashcards, quiz, mind map, glossary, and more.

Built with **Node.js · Express · MongoDB · EJS · Groq AI (Whisper + LLaMA 3.3)**

---

## ✨ Feature Overview

### Core Pipeline
| Feature | Description |
|---|---|
| 📤 Upload / Record | Upload MP3, WAV, OGG, FLAC, M4A, WebM or record directly in browser |
| 🎙️ Transcription | Groq Whisper `whisper-large-v3-turbo` — fast, multilingual STT |
| 🧠 AI Insights | LLaMA 3.3 70B generates all study materials from the transcript |
| 📊 Dashboard | Browse, search, filter, sort all lectures with real-time status |
| 📈 Stats | Aggregate stats — total words, subjects, difficulty breakdown |

### AI-Generated Study Materials (per lecture)
| Output | Description |
|---|---|
| 🧠 Summary | 3–5 sentence paragraph overview |
| 💡 Key Concepts | Numbered list of core ideas |
| 🔬 Key Formulas | Important equations and definitions |
| 🗺️ Mind Map | Interactive visual topic tree |
| 📖 Glossary | Term → definition pairs |
| 📌 Action Items | Homework / follow-up tasks |
| 🔗 Related Topics | Suggested further reading |
| ❓ Study Questions | 5 exam-style questions |
| 🃏 Flashcards | Flip-card Q&A study mode |
| 📝 Quiz | Interactive multiple-choice quiz with scoring |
| 🧒 ELI5 | "Explain Like I'm 5" simplified explanation |
| 💬 Chat | Ask anything about the lecture (RAG-style Q&A) |
| 📝 Notes | Personal notes saved per lecture |
| ⭐ Star | Bookmark important lectures |

### Input Sources
| Source | How it works |
|---|---|
| 🌐 Web Browser | Upload file or record mic directly in the browser |
| ⏱️ Live Lecture | Real-time chunked recording — mini summaries every 5 min, final summary at end |
| 📡 ESP32 Smart Mic | IoT microphone streams raw PCM audio over WiFi → saved as WAV |
| 🍓 Raspberry Pi | Python service records via INMP441 mic and uploads WAV to the server |

### Export & Share
| Option | Description |
|---|---|
| ⬇️ Transcript TXT | Download raw transcript as `.txt` |
| 📂 JSON Export | Full lecture data as `.json` |
| 🖨️ Print | Browser print with clean print stylesheet |
| 📱 WhatsApp Share | Share summary via WhatsApp link |

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js v18+ |
| Framework | Express.js 4 |
| Database | MongoDB + Mongoose 8 |
| Templates | EJS (server-side rendering) |
| Real-time | Socket.io 4 |
| File Uploads | Multer |
| STT | Groq Whisper `whisper-large-v3-turbo` |
| AI Insights | Groq LLaMA `llama-3.3-70b-versatile` |
| Styling | Pure CSS — dark/light theme, responsive |
| IoT | ESP32 (Arduino C++) + Raspberry Pi (Python 3) |

---

## 📁 Project Structure

```
ai-lecture-assistant/
│
├── controllers/
│   ├── lectureController.js      # All lecture handlers + ESP32 streaming logic
│   └── liveLectureController.js  # Live lecture session (chunked recording)
│
├── models/
│   ├── Lecture.js                # Mongoose schema — all AI fields
│   └── LiveLectureSession.js     # Live session schema
│
├── routes/
│   └── lectureRoutes.js          # All Express routes + Multer configs
│
├── services/
│   ├── geminiService.js          # Groq LLaMA — insights, chat, ELI5, summaries
│   └── speechService.js          # Groq Whisper — transcription
│
├── views/
│   ├── partials/
│   │   ├── header.ejs            # Navbar, theme toggle, Socket.io script
│   │   └── footer.ejs            # Footer
│   ├── index.ejs                 # Home — upload / browser record
│   ├── dashboard.ejs             # Lecture grid — search, filter, sort
│   ├── lecture.ejs               # Full results page — all AI outputs
│   ├── quiz.ejs                  # Interactive quiz page
│   ├── flashcards.ejs            # Flip-card study mode
│   ├── liveStart.ejs             # Live lecture — start form
│   ├── liveRecording.ejs         # Live lecture — recording + mini summaries
│   ├── liveResult.ejs            # Live lecture — final notes
│   ├── stats.ejs                 # Aggregate statistics
│   └── error.ejs                 # Error page
│
├── public/
│   └── css/style.css             # All styles (dark + light theme)
│
├── esp32/
│   ├── smart_mic/
│   │   └── smart_mic.ino         # ESP32 firmware — WiFi + PCM audio streaming
│   ├── smart_mic_s3/
│   │   └── smart_mic_s3.ino      # ESP32-S3 variant
│   └── debug_test/
│       └── debug_test.ino        # Connectivity test firmware
│
├── raspberry_pi/
│   ├── lecture_service.py        # Python recording + upload service
│   ├── lecture_gui.py            # Optional GUI version
│   ├── requirements.txt          # Python deps
│   └── README.md                 # Pi-specific setup guide
│
├── uploads/                      # Audio files (gitignored except .gitkeep)
│   ├── esp32_streams/            # WAV files from ESP32
│   └── live/                     # Temp chunks from live recording
│
├── server.js                     # Entry point — Express + Socket.io + MongoDB
├── .env                          # Your environment variables (never commit)
├── .env.example                  # Template
├── nodemon.json                  # Nodemon config
└── package.json
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) v18+
- [MongoDB](https://www.mongodb.com/try/download/community) locally **or** a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster
- A free [Groq API key](https://console.groq.com) — used for both Whisper STT and LLaMA AI

### 1. Clone & Install

```bash
git clone <your-repo-url>
cd ai-lecture-assistant
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in your values:

```env
# MongoDB
MONGODB_URI=mongodb://localhost:27017/lecture_assistant
# or Atlas:
# MONGODB_URI=mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/lecture_assistant

# Groq — powers both Whisper STT and LLaMA AI insights
GROQ_API_KEY=your_groq_api_key_here

# Server port
PORT=3000

# ESP32 Smart Mic auth (leave blank to disable)
ESP32_API_KEY=esp32-secret-key-change-me

# Auto-process ESP32 uploads immediately (true/false)
AUTO_PROCESS_ESP32=false

# Raspberry Pi auth (leave blank to disable)
PI_API_KEY=pi-secret-key-change-me
```

> Get a **free** Groq API key at [console.groq.com](https://console.groq.com) — generous free tier, no credit card needed.

### 3. Start MongoDB

**Local:**
```bash
# macOS (Homebrew)
brew services start mongodb-community

# Linux
sudo systemctl start mongod

# Windows
net start MongoDB
```

**Atlas:** Just paste your `mongodb+srv://` URI into `.env` — nothing else needed.

### 4. Run

```bash
# Development (auto-restart)
npm run dev

# Production
npm start
```

Open **http://localhost:3000** 🎉

---

## 📖 Usage Guide

### Standard Lecture (Upload or Record)

1. Go to **http://localhost:3000**
2. Enter a title, subject, and language
3. Upload an audio file **or** click the mic button to record in-browser
4. Click **Save & Upload**
5. On the Dashboard, click **🤖 Process** on the pending lecture
6. Once done, click **👁️ View Results** to see all AI outputs

### Live Lecture (Real-time)

1. Go to **⏱️ Live Lecture** in the navbar
2. Enter a title and click **Start Recording**
3. The browser records in 30-second chunks — mini summaries appear every 5 minutes
4. Click **End Lecture** when done
5. The final structured notes are generated automatically

### Interactive Study

After a lecture is processed:
- Click **🃏 Flashcards** to study with flip cards — rate each card as "Got It" or "Need Review", shuffle the deck
- Click **📝 Take Quiz** for a scored multiple-choice quiz with instant feedback and retry

### Chat with Your Lecture

On any processed lecture page, scroll to the **💬 Chat** tab and ask questions like:
- *"What is the main formula discussed?"*
- *"Summarize the second half of the lecture"*
- *"Give me 3 exam tips based on this content"*

---

## 📡 ESP32 Smart Mic Setup

The ESP32 acts as a wireless microphone — it streams raw PCM audio over WiFi to the server in real time.

### Hardware Required
- ESP32 dev board (any variant — WROOM, S3, etc.)
- INMP441 I2S microphone module

### Wiring (INMP441 → ESP32)

| INMP441 Pin | ESP32 Pin |
|---|---|
| VDD | 3.3V |
| GND | GND |
| SD (data) | GPIO 32 |
| SCK (clock) | GPIO 14 |
| WS (word select) | GPIO 15 |
| L/R | GND (mono left) |

### Firmware Setup

1. Open `esp32/smart_mic/smart_mic.ino` in Arduino IDE
2. Install board: **ESP32 by Espressif** via Board Manager
3. Edit these lines at the top of the sketch:

```cpp
const char* ssid       = "YOUR_WIFI_SSID";
const char* password   = "YOUR_WIFI_PASSWORD";
const char* serverUrl  = "http://YOUR_PC_IP:3000";
const char* apiKey     = "esp32-secret-key-change-me"; // must match ESP32_API_KEY in .env
```

4. Select your board and port, then **Upload**
5. Open Serial Monitor (115200 baud) to confirm WiFi connection

### Using the Smart Mic

1. On the Dashboard, click **🎙️ Connect Smart Mic**
2. The panel shows device online/offline status and pairing info
3. Power on the ESP32 — it will appear as **Online** within ~15 seconds
4. Click **▶ Start Recording** in the UI
5. Speak into the mic
6. Click **⏹ Stop** when done
7. Click **Upload & Process** — the WAV is sent through the AI pipeline

### How the Streaming Works

```
ESP32 (I2S mic) → raw PCM chunks (32KB each) → POST /api/audio
Server buffers chunks in memory per stream ID
On final chunk → assembles WAV (16kHz, 16-bit mono) → saves to uploads/esp32_streams/
User clicks Upload → Groq Whisper transcribes → LLaMA generates insights
```

---

## 🍓 Raspberry Pi Setup

The Pi records via an INMP441 mic and uploads the WAV directly to the server.

### Requirements
- Raspberry Pi (any model with WiFi)
- INMP441 I2S microphone
- Python 3 + `requests` library

### Setup

```bash
# On the Pi
pip3 install requests

# Edit the script
nano raspberry_pi/lecture_service.py
# Set: SERVER_URL = "http://YOUR_PC_IP:3000"
# Set: API_KEY = "pi-secret-key-change-me"  # must match PI_API_KEY in .env
```

### Run

```bash
python3 raspberry_pi/lecture_service.py
```

Follow the prompts — enter a title, press Enter to start/stop recording. The file uploads automatically and appears on the Dashboard.

> See `raspberry_pi/README.md` for detailed mic detection and troubleshooting steps.

---

## 🔌 API Reference

All endpoints return JSON unless noted.

### Lecture Management

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Home page |
| `GET` | `/lectures` | Dashboard |
| `GET` | `/lectures/:id` | Lecture results page |
| `POST` | `/upload-lecture` | Upload audio file (multipart) |
| `POST` | `/process-lecture/:id` | Trigger AI processing |
| `POST` | `/delete-lecture/:id` | Delete lecture + audio file |
| `GET` | `/stats` | Statistics page |
| `GET` | `/quiz/:id` | Interactive quiz page |
| `GET` | `/flashcards/:id` | Flashcard study page |

### Lecture API

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/lecture-status/:id` | Poll processing status |
| `POST` | `/api/chat-lecture/:id` | Chat with lecture (body: `{message}`) |
| `POST` | `/api/star/:id` | Toggle starred |
| `POST` | `/api/notes/:id` | Save notes (body: `{notes}`) |
| `POST` | `/api/explain-simple/:id` | ELI5 explanation |
| `GET` | `/export-transcript/:id` | Download transcript as TXT |
| `GET` | `/export-lecture/:id` | Download full data as JSON |

### ESP32 / IoT Device

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/audio` | Stream raw PCM chunk (binary, `application/octet-stream`) |
| `POST` | `/api/upload-audio` | Upload complete WAV file (multipart) |
| `POST` | `/api/device/ping` | ESP32 heartbeat — returns current command |
| `GET` | `/api/device/status` | Device online status + current state |
| `GET` | `/api/device/stream-status` | Active stream info |
| `POST` | `/api/device/command` | UI sends start/stop command |
| `POST` | `/api/device/process` | Finalize recording + create lecture |

### Raspberry Pi

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/lecture/upload-live` | Upload WAV from Pi (multipart + `X-Api-Key` header) |

### Live Lecture

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/live` | Start form |
| `GET` | `/live/:sessionId` | Recording page |
| `GET` | `/live/:sessionId/result` | Final notes page |
| `POST` | `/api/live/start` | Create session (body: `{title, subject, language}`) |
| `POST` | `/api/live/chunk/:sessionId` | Upload 30s audio chunk (multipart) |
| `GET` | `/api/live/session/:sessionId` | Poll session state |
| `POST` | `/api/live/end/:sessionId` | End session → trigger final summary |

---

## 🗄️ Data Model

### Lecture

```js
{
  title: String,           // required
  subject: String,         // default: 'General'
  language: String,        // BCP-47, default: 'en'
  audioPath: String,       // relative path to uploaded file
  status: String,          // 'pending' | 'processing' | 'done' | 'error'
  starred: Boolean,
  notes: String,
  transcript: String,      // Whisper output
  summary: String,
  difficulty: String,      // 'beginner' | 'intermediate' | 'advanced'
  mindmap: Object,         // { topic, subtopics: [...] }
  keyConcepts: [String],
  questions: [String],
  keyFormulas: [String],
  flashcards: [{ question, answer }],
  quiz: [{ question, options: [String], answer }],
  glossary: [{ term, definition }],
  actionItems: [String],
  relatedTopics: [String],
  createdAt: Date
}
```

### LiveLectureSession

```js
{
  title: String,
  subject: String,
  language: String,
  status: String,           // 'recording' | 'finalizing' | 'finalized'
  transcriptSegments: [{ text, chunkIndex }],
  fullTranscript: String,
  miniSummaries: [{ part, text }],
  lastSummarizedChunkIndex: Number,
  finalSummary: {
    headings: [String],
    keyConcepts: [String],
    importantPoints: [String],
    shortExplanation: String
  },
  startedAt: Date,
  endedAt: Date
}
```

---

## ⚙️ Configuration Reference

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | ✅ | MongoDB connection string |
| `GROQ_API_KEY` | ✅ | Groq API key — Whisper STT + LLaMA insights |
| `PORT` | ❌ | Server port (default: `3000`) |
| `ESP32_API_KEY` | ❌ | Shared secret for ESP32 auth (leave blank to disable) |
| `AUTO_PROCESS_ESP32` | ❌ | `true` to auto-run AI pipeline on ESP32 upload |
| `PI_API_KEY` | ❌ | Shared secret for Raspberry Pi auth |

---

## 🔧 Troubleshooting

| Problem | Fix |
|---|---|
| `MongoDB connection failed` | Check `MONGODB_URI` in `.env`. For Atlas, whitelist your IP in Network Access |
| `Transcription failed: file too large` | Groq Whisper limit is 10MB. Use a shorter recording |
| `Processing failed: JSON parse error` | Groq returned malformed JSON — retry, the parser auto-recovers on truncated responses |
| `ESP32 shows offline` | Check WiFi credentials in firmware, ensure PC and ESP32 are on same network |
| `No audio from ESP32` | Check I2S wiring, especially L/R pin tied to GND for mono |
| `Pi: arecord no soundcards found` | Run `sudo modprobe snd-bcm2835` on the Pi |
| `Port 3000 already in use` | Change `PORT` in `.env` or kill the existing process |

---

## 📄 License

MIT
