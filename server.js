// ============================================================
// server.js
// Application entry point.
//
// 1. Loads environment variables from .env
// 2. Connects to MongoDB
// 3. Configures Express (static files, EJS, body parsing)
// 4. Mounts routes
// 5. Creates /uploads directory if it doesn't exist
// 6. Starts the HTTP server
// ============================================================

// ── DNS Fix ────────────────────────────────────────────────────
// Node.js on Windows sometimes fails SRV lookups (ECONNREFUSED) for MongoDB
// Atlas (mongodb+srv://) because it uses the system DNS which may not support
// SRV over the loopback interface. Force IPv4 and use reliable DNS servers.
const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");
// dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

require("dotenv").config(); // Must be first — loads .env into process.env

const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const fs = require("fs");

const http = require("http");
const { Server } = require("socket.io");
const lectureRoutes = require("./routes/lectureRoutes");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer);
const PORT = process.env.PORT || 3000;

// Make io accessible in controllers
app.set("io", io);

io.on("connection", (socket) => {
  console.log("🔌 Client connected:", socket.id);
  socket.on("disconnect", () => console.log("🔌 Client disconnected:", socket.id));
});

// ── Ensure /uploads and uploads/live exist ────────────────────
const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  console.log("📁 Created /uploads directory");
}
const liveUploadsDir = path.join(uploadsDir, "live");
if (!fs.existsSync(liveUploadsDir)) {
  fs.mkdirSync(liveUploadsDir, { recursive: true });
  console.log("📁 Created /uploads/live directory");
}
const esp32UploadsDir = path.join(uploadsDir, "esp32_streams");
if (!fs.existsSync(esp32UploadsDir)) {
  fs.mkdirSync(esp32UploadsDir, { recursive: true });
  console.log("📁 Created /uploads/esp32_streams directory");
}

// ── View Engine ───────────────────────────────────────────────
// Use EJS as the templating engine
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// ── Static Files ──────────────────────────────────────────────
// Serve CSS, images, etc. from /public
app.use(express.static(path.join(__dirname, "public")));

// Serve uploaded audio files at /uploads URL path (optional — for playback)
app.use("/uploads", express.static(uploadsDir));

// Serve generated videos
app.use("/services/video/temp/output", express.static(
  path.join(__dirname, "services", "video", "temp", "output")
));

// ── Body Parsing ──────────────────────────────────────────────
// Parse form fields (application/x-www-form-urlencoded)
app.use(express.urlencoded({ extended: true, limit: "500mb" }));
// Parse JSON bodies (for any future API endpoints)
app.use(express.json({ limit: "500mb" }));

// Parse raw binary data (for ESP32 audio streaming)
app.use(express.raw({ type: 'application/octet-stream', limit: '10mb' }));

// ── Routes ────────────────────────────────────────────────────
app.use("/", lectureRoutes);

// All API routes (including /api/audio for Smart Mic) are defined in lectureRoutes.js

// ── 404 Handler ───────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).render("error", {
    title: "404 — Page Not Found",
    message: `The page "${req.originalUrl}" does not exist.`,
  });
});

// ── Global Error Handler ──────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err.message);
  const isDbError =
    err.name === "MongoServerSelectionError" ||
    err.message?.includes("ECONNREFUSED") ||
    err.message?.includes("querySrv");
  const message = isDbError
    ? "Database is connecting or unavailable. Please wait a moment and refresh. If using Atlas, check Network Access and that your cluster is resumed."
    : err.message || "An unexpected error occurred.";
  res.status(500).render("error", { title: "Server Error", message });
});

// ── MongoDB Connection ────────────────────────────────────────
// Loads MONGODB_URI from .env; fallback 127.0.0.1 (avoids IPv6 localhost issues).
// Local: start MongoDB first — Windows: net start MongoDB | macOS: brew services start mongodb-community | Linux: sudo systemctl start mongod
// Atlas: set MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/lecture_assistant in .env (see MONGOB.md).
// Use 127.0.0.1 only for local URIs; leave Atlas (mongodb+srv://) unchanged.
function getMongoUri() {
  const raw = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (raw && raw.length > 0) {
    if (raw.startsWith("mongodb+srv://")) return raw;
    return raw.replace(/localhost/g, "127.0.0.1");
  }
  return "mongodb://127.0.0.1:27017/lecture_assistant";
}

const MONGODB_URI = getMongoUri();
const MONGO_OPTIONS = {
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 10000,
};

async function connectWithRetry(retryDelayMs = 5000) {
  for (;;) {
    try {
      await mongoose.connect(MONGODB_URI, MONGO_OPTIONS);
      const displayUri = MONGODB_URI.includes("@")
        ? MONGODB_URI.replace(/:[^:@]+@/, ":***@")
        : MONGODB_URI;
      console.log("✅ MongoDB connected:", displayUri);
      return;
    } catch (err) {
      console.error("❌ MongoDB connection failed:", err.message);
      console.error(
        "   → Atlas: check Network Access (add your IP) and resume cluster if paused.",
      );
      console.error(
        "   → Local: run `mongod` or `net start MongoDB` (Windows).",
      );
      console.error(`   → Retrying in ${retryDelayMs / 1000}s...`);
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
}

// Start HTTP server immediately so the app is reachable; connect MongoDB in background.
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 AI Lecture Assistant running at http://0.0.0.0:${PORT}`);
  console.log("   Press Ctrl+C to stop.");
});
connectWithRetry(5000);
