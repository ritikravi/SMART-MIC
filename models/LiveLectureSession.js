// ============================================================
// models/LiveLectureSession.js
// Session for long live lectures: chunk-based transcript + mini summaries + final summary.
// ============================================================

const mongoose = require('mongoose');

const TranscriptSegmentSchema = new mongoose.Schema({
  text: { type: String, default: '' },
  chunkIndex: { type: Number, required: true },
}, { _id: false });

const MiniSummarySchema = new mongoose.Schema({
  part: { type: Number, required: true },
  text: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const LiveLectureSessionSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  subject: { type: String, default: 'General' },
  language: { type: String, default: 'en' },

  status: {
    type: String,
    enum: ['recording', 'finalizing', 'finalized'],
    default: 'recording',
  },

  // Each 30s chunk → one segment. Used to slice "last 5 min" for mini summaries.
  transcriptSegments: { type: [TranscriptSegmentSchema], default: [] },
  // Full transcript (concatenated) for display and polling. Kept in sync with segments.
  fullTranscript: { type: String, default: '' },

  // Every ~5 min of transcript we generate a bullet-point mini summary.
  miniSummaries: { type: [MiniSummarySchema], default: [] },
  // Index of last chunk we summarized (so we know which segments to summarize next).
  lastSummarizedChunkIndex: { type: Number, default: -1 },

  // After "End Lecture": combined structured notes from all mini summaries.
  finalSummary: {
    headings: { type: [String], default: [] },
    keyConcepts: { type: [String], default: [] },
    importantPoints: { type: [String], default: [] },
    shortExplanation: { type: String, default: '' },
  },

  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date },
});

module.exports = mongoose.model('LiveLectureSession', LiveLectureSessionSchema);
