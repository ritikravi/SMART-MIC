// ============================================================
// models/Lecture.js
// ============================================================

const mongoose = require('mongoose');

const FlashcardSchema = new mongoose.Schema(
  { question: String, answer: String }, { _id: false }
);
const QuizSchema = new mongoose.Schema(
  { question: String, options: [String], answer: String }, { _id: false }
);
const GlossarySchema = new mongoose.Schema(
  { term: String, definition: String }, { _id: false }
);

const LectureSchema = new mongoose.Schema({
  // Basic info
  title: { type: String, required: true, trim: true },
  subject: { type: String, default: 'General' },
  language: { type: String, default: 'en' },
  audioPath: { type: String, required: true },

  // User interactions
  starred: { type: Boolean, default: false },
  notes: { type: String, default: '' },

  // Processing state
  status: {
    type: String,
    enum: ['pending', 'processing', 'done', 'error'],
    default: 'pending',
  },

  // STT output
  transcript: { type: String, default: '' },

  // AI insights
  summary: { type: String, default: '' },
  difficulty: { type: String, default: '' },
  mindmap: { type: mongoose.Schema.Types.Mixed },
  keyConcepts: { type: [String], default: [] },
  questions: { type: [String], default: [] },
  keyFormulas: { type: [String], default: [] },
  flashcards: { type: [FlashcardSchema], default: [] },
  quiz: { type: [QuizSchema], default: [] },
  glossary: { type: [GlossarySchema], default: [] },
  actionItems: { type: [String], default: [] },
  relatedTopics: { type: [String], default: [] },

  // AI Video generation (optional — populated by /api/generate-video/:id)
  videoPath:   { type: String, default: '' },
  videoStatus: { type: String, enum: ['none', 'generating', 'done', 'error'], default: 'none' },

  // Structured flowchart video (populated by /api/generate-structured-video/:id)
  structuredVideoPath:   { type: String, default: '' },
  structuredVideoStatus: { type: String, enum: ['none', 'generating', 'done', 'error'], default: 'none' },

  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Lecture', LectureSchema);
