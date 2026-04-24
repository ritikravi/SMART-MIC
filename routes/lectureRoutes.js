// ============================================================
// routes/lectureRoutes.js
// ============================================================

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const router = express.Router();

const {
  getHome,
  uploadLecture,
  processLecture,
  getDashboard,
  getLecture,
  deleteLecture,
  getStats,
  getLectureStatus,
  chatLecture,
  toggleStar,
  saveNotes,
  explainLectureSimple,
  exportJson,
  exportTranscript,
  uploadFromDevice,
  pingDevice,
  getDeviceStatus,
  receiveRawAudio,
  getStreamStatus,
  sendCommand,
  processLastRecording,
  uploadLive,
  getQuizPage,
  getFlashcardsPage,
} = require("../controllers/lectureController");
const {
  startSession,
  uploadChunk,
  getSession,
  endSession,
  getLivePage,
  getLiveRecordingPage,
  getLiveResultPage,
} = require("../controllers/liveLectureController");

// ── Multer ────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) =>
    cb(null, path.join(__dirname, "..", "uploads")),
  filename: (req, file, cb) =>
    cb(null, `lecture-${Date.now()}${path.extname(file.originalname)}`),
});
const fileFilter = (req, file, cb) => {
  const mime = file.mimetype || "";
  if (mime.startsWith("audio/") || mime.startsWith("video/")) {
    cb(null, true);
  } else {
    cb(new Error("Only audio or video files are allowed."), false);
  }
};
const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 500 * 1024 * 1024 },
});

// Custom middleware to handle Multer errors
const handleUploadErrors = (req, res, next) => {
  const uploadMiddleware = upload.single("audioFile");

  uploadMiddleware(req, res, function (err) {
    if (err instanceof multer.MulterError) {
      // A Multer error occurred when uploading.
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).render("index", {
          title: "LectureAI — Record",
          error: "File too large. Maximum size is 500MB.",
        });
      }
      return res.status(400).render("index", {
        title: "LectureAI — Record",
        error: `File upload error: ${err.message}`,
      });
    } else if (err) {
      // An unknown error occurred when uploading.
      return res.status(400).render("index", {
        title: "LectureAI — Record",
        error: err.message || "An unknown error occurred during upload.",
      });
    }

    // Everything went fine.
    next();
  });
};

// ── Live lecture: chunk upload storage (files deleted after transcription) ───
const liveChunkStorage = multer.diskStorage({
  destination: (req, file, cb) =>
    cb(null, path.join(__dirname, "..", "uploads", "live")),
  filename: (req, file, cb) =>
    cb(
      null,
      `chunk-${Date.now()}${path.extname(file.originalname) || ".webm"}`,
    ),
});
const liveChunkUpload = multer({
  storage: liveChunkStorage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 },
}).single("audio");

const {
  startVideoGeneration,
  getVideoStatus,
  startStructuredVideoGeneration,
  getStructuredVideoStatus,
} = require("../controllers/videoController");

router.get("/", getHome);
router.get("/live", getLivePage);
router.get("/live/:sessionId", getLiveRecordingPage);
router.get("/live/:sessionId/result", getLiveResultPage);
router.get("/lectures", getDashboard);
router.get("/lectures/:id", getLecture);
router.get("/stats", getStats);
router.get("/quiz/:id", getQuizPage);
router.get("/flashcards/:id", getFlashcardsPage);

// ── Form Action Routes ────────────────────────────────────────
router.post("/upload-lecture", handleUploadErrors, uploadLecture);
router.post("/process-lecture/:id", processLecture);
router.post("/delete-lecture/:id", deleteLecture);

// ── API Routes (JSON) ─────────────────────────────────────────
router.get("/api/lecture-status/:id", getLectureStatus);
router.post("/api/chat-lecture/:id", chatLecture);
router.post("/api/star/:id", toggleStar);
router.post("/api/notes/:id", saveNotes);
router.post("/api/explain-simple/:id", explainLectureSimple);
router.get("/export-lecture/:id", exportJson);
router.get("/export-transcript/:id", exportTranscript);

// ── Video Generation ──────────────────────────────────────────
router.post("/api/generate-video/:id", startVideoGeneration);
router.get("/api/video-status/:id", getVideoStatus);

// ── Structured Flowchart Video ────────────────────────────────
router.post("/api/generate-structured-video/:id", startStructuredVideoGeneration);
router.get("/api/structured-video-status/:id", getStructuredVideoStatus);

// ── ESP32 / IoT Device Upload ─────────────────────────────
// Separate multer instance allows up to 50 MB (WAV from long recordings)
const deviceStorage = multer.diskStorage({
  destination: (req, file, cb) =>
    cb(null, path.join(__dirname, "..", "uploads")),
  filename: (req, file, cb) => {
    const src = (req.body.source || "device").replace(/[^a-z0-9]/gi, "_");
    cb(
      null,
      `${src}-${Date.now()}${path.extname(file.originalname) || ".wav"}`,
    );
  },
});
const deviceUpload = multer({
  storage: deviceStorage,
  fileFilter, // reuse existing audio/video filter
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
}).single("audioFile");

const handleDeviceUpload = (req, res, next) => {
  deviceUpload(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return res
        .status(400)
        .json({ error: `File upload error: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message || "Upload failed." });
    }
    next();
  });
};

// POST /api/upload-audio
// Called by ESP32 every 30 seconds with a WAV file.
// Optional header: X-Api-Key: <ESP32_API_KEY from .env>
// Optional env   : AUTO_PROCESS_ESP32=true  (triggers AI pipeline immediately)
router.post("/api/upload-audio", handleDeviceUpload, uploadFromDevice);

// ── Raspberry Pi Live Upload ──────────────────────────────────
// POST /api/lecture/upload-live — called by Pi Python service
const piStorage = multer.diskStorage({
  destination: (req, file, cb) =>
    cb(null, path.join(__dirname, "..", "uploads")),
  filename: (req, file, cb) =>
    cb(null, `pi-${Date.now()}${path.extname(file.originalname) || ".wav"}`),
});
const piUpload = multer({
  storage: piStorage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 },
}).single("audioFile");

router.post("/api/lecture/upload-live", (req, res, next) => {
  piUpload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload failed." });
    next();
  });
}, uploadLive);

// GET /api/device/status — frontend polling
router.get("/api/device/status", getDeviceStatus);

// GET /api/device/stream-status — frontend polling for active recording
router.get("/api/device/stream-status", getStreamStatus);

// POST /api/device/ping — ESP32 polling (called every ~15s from firmware)
router.post("/api/device/ping", pingDevice);

// POST /api/device/command — UI triggered start/stop
router.post("/api/device/command", express.json(), sendCommand);

// POST /api/device/process — UI triggered upload & process
router.post("/api/device/process", express.json(), processLastRecording);

// Accept binary audio data from ESP32
router.post("/api/audio", receiveRawAudio);

// ── Live lecture API ─────────────────────────────────────────
router.post("/api/live/start", express.json(), startSession);
router.post(
  "/api/live/chunk/:sessionId",
  (req, res, next) => {
    liveChunkUpload(req, res, (err) => {
      if (err)
        return res.status(400).json({ error: err.message || "Upload failed." });
      next();
    });
  },
  uploadChunk,
);
router.get("/api/live/session/:sessionId", getSession);
router.post("/api/live/end/:sessionId", endSession);

module.exports = router;
