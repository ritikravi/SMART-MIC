// ============================================================
// controllers/liveLectureController.js
// Handles long live lectures: start session, upload 30s chunks, mini summaries, end & final summary.
// ============================================================

const path = require('path');
const fs = require('fs');
const LiveLectureSession = require('../models/LiveLectureSession');
const { transcribeChunkFile } = require('../services/speechService');
const { generateMiniSummary, generateFinalSummaryFromMiniSummaries } = require('../services/geminiService');

// Chunks are 30s; we want a mini summary every 5 minutes → every 10 chunks.
const CHUNKS_PER_MINI_SUMMARY = 10;

/**
 * POST /api/live/start
 * Body: { title, subject?, language? }
 * Creates a new live lecture session. Returns sessionId for chunk uploads and polling.
 */
async function startSession(req, res) {
  try {
    const { title, subject, language } = req.body;
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Title is required.' });
    }
    const session = await LiveLectureSession.create({
      title: String(title).trim(),
      subject: subject || 'General',
      language: language || 'en',
      status: 'recording',
    });
    res.status(201).json({ sessionId: session._id.toString() });
  } catch (err) {
    console.error('Live start error:', err.message);
    res.status(500).json({ error: err.message || 'Failed to start session.' });
  }
}

/**
 * POST /api/live/chunk/:sessionId
 * Multipart: audio file + chunkIndex (form field).
 * Transcribes chunk, appends to session. Every CHUNKS_PER_MINI_SUMMARY chunks, generates a mini summary.
 * Does NOT send full transcript to AI — only the new 5-min portion for mini summary.
 */
async function uploadChunk(req, res) {
  const sessionId = req.params.sessionId;
  const chunkIndex = parseInt(req.body.chunkIndex, 10);
  let chunkPath = null;

  try {
    if (!req.file || !req.file.path) {
      return res.status(400).json({ error: 'No audio chunk file received.' });
    }
    chunkPath = req.file.path;
    if (Number.isNaN(chunkIndex) || chunkIndex < 0) {
      return res.status(400).json({ error: 'Valid chunkIndex required.' });
    }

    const session = await LiveLectureSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    if (session.status !== 'recording') {
      return res.status(400).json({ error: 'Session is not recording.' });
    }

    const language = session.language || 'en';
    const text = await transcribeChunkFile(chunkPath, language);

    session.transcriptSegments.push({ text, chunkIndex });
    session.fullTranscript = session.transcriptSegments
      .sort((a, b) => a.chunkIndex - b.chunkIndex)
      .map((s) => s.text)
      .join(' ');
    await session.save();

    // Every 5 minutes = 10 chunks: generate mini summary for the segment range since last summary.
    const segments = session.transcriptSegments.sort((a, b) => a.chunkIndex - b.chunkIndex);
    const lastSummarized = session.lastSummarizedChunkIndex;
    const shouldRunMini = (chunkIndex + 1) % CHUNKS_PER_MINI_SUMMARY === 0;
    if (shouldRunMini) {
      const fromChunk = lastSummarized + 1;
      const toChunk = chunkIndex;
      const portion = segments
        .filter((s) => s.chunkIndex >= fromChunk && s.chunkIndex <= toChunk)
        .map((s) => s.text)
        .join(' ');
      if (portion.trim()) {
        try {
          const miniText = await generateMiniSummary(portion);
          if (miniText) {
            session.miniSummaries.push({
              part: session.miniSummaries.length + 1,
              text: miniText,
            });
            session.lastSummarizedChunkIndex = toChunk;
            await session.save();
          }
        } catch (miniErr) {
          console.error('Mini summary error:', miniErr.message);
        }
      }
    }

    res.json({
      chunkIndex,
      transcript: text,
      fullTranscript: session.fullTranscript,
      miniSummaries: session.miniSummaries,
    });
  } catch (err) {
    console.error('Chunk upload error:', err.message);
    res.status(500).json({ error: err.message || 'Chunk processing failed.' });
  } finally {
    if (chunkPath && fs.existsSync(chunkPath)) {
      try {
        fs.unlinkSync(chunkPath);
      } catch (_) {}
    }
  }
}

/**
 * GET /api/live/session/:sessionId
 * Returns current session state for polling: transcript, mini summaries, status, finalSummary when finalized.
 */
async function getSession(req, res) {
  try {
    const session = await LiveLectureSession.findById(req.params.sessionId)
      .select('title subject language status fullTranscript miniSummaries finalSummary startedAt endedAt')
      .lean();
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    res.json({
      sessionId: session._id.toString(),
      title: session.title,
      subject: session.subject,
      language: session.language,
      status: session.status,
      fullTranscript: session.fullTranscript || '',
      miniSummaries: session.miniSummaries || [],
      finalSummary: session.finalSummary || null,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to get session.' });
  }
}

/**
 * POST /api/live/end/:sessionId
 * Marks session as finalizing, then in background: combine mini summaries → AI → finalSummary, set status finalized.
 * Returns immediately; client should poll GET /api/live/session/:id until status is 'finalized'.
 */
async function endSession(req, res) {
  const sessionId = req.params.sessionId;
  try {
    const session = await LiveLectureSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    if (session.status !== 'recording') {
      return res.status(400).json({ error: 'Session already ended or finalizing.' });
    }

    session.status = 'finalizing';
    session.endedAt = new Date();
    await session.save();

    res.json({ status: 'finalizing', sessionId });

    // Background: generate final summary from mini summaries only (no full transcript).
    (async () => {
      try {
        const texts = (session.miniSummaries || []).map((m) => m.text).filter(Boolean);
        const finalSummary = await generateFinalSummaryFromMiniSummaries(texts);
        await LiveLectureSession.findByIdAndUpdate(sessionId, {
          status: 'finalized',
          finalSummary,
        });
      } catch (err) {
        console.error('Final summary error:', err.message);
        await LiveLectureSession.findByIdAndUpdate(sessionId, {
          status: 'finalized',
          finalSummary: {
            headings: [],
            keyConcepts: [],
            importantPoints: [],
            shortExplanation: 'Final summary could not be generated: ' + (err.message || 'Unknown error'),
          },
        });
      }
    })();
  } catch (err) {
    console.error('End session error:', err.message);
    res.status(500).json({ error: err.message || 'Failed to end session.' });
  }
}

/**
 * GET /live — Show start form for a new live lecture.
 */
async function getLivePage(req, res) {
  res.render('liveStart', { title: 'Live Lecture — Start' });
}

/**
 * GET /live/:sessionId — Recording page: live transcript, mini summaries, End Lecture.
 */
async function getLiveRecordingPage(req, res) {
  const session = await LiveLectureSession.findById(req.params.sessionId)
    .select('title subject language status')
    .lean();
  if (!session) return res.status(404).render('error', { title: '404', message: 'Session not found.' });
  if (session.status === 'finalizing' || session.status === 'finalized') {
    return res.redirect(`/live/${req.params.sessionId}/result`);
  }
  res.render('liveRecording', {
    title: 'Live Lecture — Recording',
    sessionId: req.params.sessionId,
    session,
  });
}

/**
 * GET /live/:sessionId/result — Final summary view after lecture ended.
 */
async function getLiveResultPage(req, res) {
  const session = await LiveLectureSession.findById(req.params.sessionId).lean();
  if (!session) return res.status(404).render('error', { title: '404', message: 'Session not found.' });
  res.render('liveResult', {
    title: `${session.title} — Lecture Notes`,
    sessionId: req.params.sessionId,
    session,
  });
}

module.exports = {
  startSession,
  uploadChunk,
  getSession,
  endSession,
  getLivePage,
  getLiveRecordingPage,
  getLiveResultPage,
};
