// ============================================================
// controllers/videoController.js
// Handles POST /api/generate-video/:id
// GET  /api/video-status/:id
// Fully additive — no changes to existing controllers.
// ============================================================

const path    = require('path');
const fs      = require('fs');
const Lecture = require('../models/Lecture');
const { generateVideo, generateStructuredVideo } = require('../services/videoService');

// ── POST /api/generate-video/:id ─────────────────────────────
// Kicks off background video generation. Returns immediately.
// Client polls GET /api/video-status/:id for progress.
const startVideoGeneration = async (req, res) => {
    const { id } = req.params;
    try {
        const lecture = await Lecture.findById(id).select('status summary videoStatus title');
        if (!lecture)
            return res.status(404).json({ error: 'Lecture not found.' });
        if (lecture.status !== 'done')
            return res.status(400).json({ error: 'Lecture must be fully processed before generating a video.' });
        if (!lecture.summary || !lecture.summary.trim())
            return res.status(400).json({ error: 'No summary available. Process the lecture first.' });
        if (lecture.videoStatus === 'generating')
            return res.status(409).json({ error: 'Video generation already in progress.' });

        // Mark as generating immediately
        await Lecture.findByIdAndUpdate(id, { videoStatus: 'generating', videoPath: '' });
        res.json({ started: true, message: 'Video generation started. Poll /api/video-status/' + id });

        // Run pipeline in background — does NOT block the response
        (async () => {
            try {
                const outputPath = await generateVideo(lecture.summary, id);

                // Store path relative to project root so it can be served as /videos/...
                const relPath = path.relative(
                    path.join(__dirname, '..'),
                    outputPath
                ).replace(/\\/g, '/');

                await Lecture.findByIdAndUpdate(id, {
                    videoStatus: 'done',
                    videoPath:   relPath,
                });
                console.log(`🎬 [VideoController] Saved videoPath: ${relPath}`);
            } catch (err) {
                console.error(`🎬 [VideoController] Error for ${id}:`, err.message);
                await Lecture.findByIdAndUpdate(id, { videoStatus: 'error', videoPath: '' });
            }
        })();

    } catch (err) {
        console.error('[VideoController] startVideoGeneration error:', err.message);
        res.status(500).json({ error: err.message || 'Failed to start video generation.' });
    }
};

// ── GET /api/video-status/:id ─────────────────────────────────
// Returns current videoStatus and videoPath (when done).
const getVideoStatus = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id).select('videoStatus videoPath title');
        if (!lecture) return res.status(404).json({ error: 'Lecture not found.' });
        res.json({
            videoStatus: lecture.videoStatus || 'none',
            videoPath:   lecture.videoPath   || '',
            videoUrl:    lecture.videoPath   ? `/${lecture.videoPath}` : null,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = { startVideoGeneration, getVideoStatus };

// ── POST /api/generate-structured-video/:id ───────────────────
const startStructuredVideoGeneration = async (req, res) => {
    const { id } = req.params;
    try {
        const lecture = await Lecture.findById(id)
            .select('status summary structuredVideoStatus title');
        if (!lecture)
            return res.status(404).json({ error: 'Lecture not found.' });
        if (lecture.status !== 'done')
            return res.status(400).json({ error: 'Lecture must be processed first.' });
        if (!lecture.summary?.trim())
            return res.status(400).json({ error: 'No summary available.' });
        if (lecture.structuredVideoStatus === 'generating')
            return res.status(409).json({ error: 'Already generating.' });

        await Lecture.findByIdAndUpdate(id, {
            structuredVideoStatus: 'generating',
            structuredVideoPath:   '',
        });
        res.json({ started: true, message: 'Structured video generation started.' });

        (async () => {
            try {
                const outputPath = await generateStructuredVideo(lecture.summary, id);
                const relPath = path.relative(
                    path.join(__dirname, '..'), outputPath
                ).replace(/\\/g, '/');
                await Lecture.findByIdAndUpdate(id, {
                    structuredVideoStatus: 'done',
                    structuredVideoPath:   relPath,
                });
                console.log(`🎬 [StructuredVideo] Saved: ${relPath}`);
            } catch (err) {
                console.error(`🎬 [StructuredVideo] Error for ${id}:`, err.message);
                await Lecture.findByIdAndUpdate(id, {
                    structuredVideoStatus: 'error',
                    structuredVideoPath:   '',
                });
            }
        })();
    } catch (err) {
        res.status(500).json({ error: err.message || 'Failed to start.' });
    }
};

// ── GET /api/structured-video-status/:id ──────────────────────
const getStructuredVideoStatus = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id)
            .select('structuredVideoStatus structuredVideoPath');
        if (!lecture) return res.status(404).json({ error: 'Lecture not found.' });
        res.json({
            videoStatus: lecture.structuredVideoStatus || 'none',
            videoPath:   lecture.structuredVideoPath   || '',
            videoUrl:    lecture.structuredVideoPath
                ? `/${lecture.structuredVideoPath}` : null,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = {
    startVideoGeneration,
    getVideoStatus,
    startStructuredVideoGeneration,
    getStructuredVideoStatus,
};
