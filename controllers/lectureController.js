// ============================================================
// controllers/lectureController.js — all request handlers
// ============================================================

const path = require('path');
const fs = require('fs');
const Lecture = require('../models/Lecture');
const { transcribeAudio } = require('../services/speechService');
const { generateLectureInsights, chatWithLecture, explainSimple } = require('../services/geminiService');

// Never show raw 413 / request_too_large API response to users
function friendlyMessage(err) {
    const errObj = err?.error?.error || err;
    const msg = String(errObj?.message || err?.message || err?.error?.message || '');
    const is413 = err?.status === 413 || err?.statusCode === 413
        || (/413|request_too_large|Request Entity Too Large|invalid_request_error/i.test(msg) && msg.includes('too large'))
        || (msg.includes('"code"') && msg.includes('request_too_large'));
    if (is413)
        return 'Content or audio is too long. Use a shorter recording (under 10MB) or less text.';
    if (msg.includes('model_')) return 'The AI feature is temporarily unavailable due to a model issue.';
    return msg || 'Something went wrong. Please try again.';
}

// ── GET / ─────────────────────────────────────────────────────
const getHome = (req, res) =>
    res.render('index', { title: 'LectureAI — Record', error: null });

// ── POST /upload-lecture ──────────────────────────────────────
const uploadLecture = async (req, res) => {
    try {
        if (!req.file)
            return res.render('index', { title: 'LectureAI — Record', error: 'Please select or record an audio file.' });

        const { title, subject, language } = req.body;
        if (!title || !title.trim())
            return res.render('index', { title: 'LectureAI — Record', error: 'Please provide a lecture title.' });

        await Lecture.create({
            title: title.trim(), subject: subject || 'General',
            language: language || 'en',
            audioPath: path.join('uploads', req.file.filename),
            status: 'pending',
        });
        res.redirect('/lectures');
    } catch (err) {
        console.error('Upload error:', err.message);
        res.render('index', { title: 'LectureAI — Record', error: err.message || 'Upload failed. Please try again.' });
    }
};

// ── POST /process-lecture/:id ─────────────────────────────────
const processLecture = async (req, res) => {
    const { id } = req.params;
    const io = req.app.get('io');
    try {
        const lecture = await Lecture.findById(id);
        if (!lecture) return res.status(404).render('error', { title: '404', message: 'Lecture not found.' });
        if (lecture.status === 'done') return res.redirect(`/lectures/${id}`);
        // Don't re-process if already processing — prevents duplicate runs on refresh
        if (lecture.status === 'processing') return res.redirect(`/lectures/${id}`);

        lecture.status = 'processing';
        await lecture.save();
        if (io) io.emit('lecture:status', { id, status: 'processing' });

        // ── Respond immediately — don't block the browser ──────
        res.redirect(`/lectures/${id}`);

        // ── Run AI pipeline in background ──────────────────────
        (async () => {
            try {
                const abs = path.join(__dirname, '..', lecture.audioPath);
                console.log(`[Process] ▶ Starting: ${id} | file: ${lecture.audioPath}`);

                // Check file exists
                if (!fs.existsSync(abs)) {
                    throw new Error(`Audio file not found: ${abs}`);
                }
                console.log(`[Process] File OK: ${(fs.statSync(abs).size/1024).toFixed(1)} KB`);

                console.log(`[Process] Transcribing...`);
                const transcript = await transcribeAudio(abs, lecture.language || 'en');
                console.log(`[Process] Transcript: ${transcript.length} chars, ${transcript.split(' ').length} words`);

                if (!transcript || !transcript.trim()) {
                    throw new Error('Transcription returned empty text');
                }

                console.log(`[Process] Generating insights...`);
                const ins = await generateLectureInsights(transcript);
                console.log(`[Process] Insights done`);

                await Lecture.findByIdAndUpdate(id, {
                    transcript,
                    ...ins,
                    status: 'done',
                });

                if (io) io.emit('lecture:done', {
                    id,
                    title: lecture.title,
                    subject: lecture.subject,
                    summary: ins.summary,
                    status: 'done',
                });
                console.log(`[Process] ✅ Done: ${id}`);
            } catch (err) {
                console.error(`[Process] ❌ FAILED ${id}: ${err.message}`);
                console.error(`[Process] Stack: ${err.stack ? err.stack.split('\n').slice(0,4).join(' | ') : 'none'}`);
                await Lecture.findByIdAndUpdate(id, { status: 'error' }).catch(() => {});
                if (io) io.emit('lecture:status', { id, status: 'error' });
            }
        })();

    } catch (err) {
        // Only reached if the pre-flight DB check fails (before redirect)
        console.error(`Processing setup error ${id}:`, err.message);
        try { await Lecture.findByIdAndUpdate(id, { status: 'error' }); } catch (_) {}
        if (io) io.emit('lecture:status', { id, status: 'error' });
        const message = friendlyMessage(err);
        res.render('error', { title: 'Error', message: `Processing failed: ${message}` });
    }
};

// ── GET /lectures ─────────────────────────────────────────────
const getDashboard = async (req, res) => {
    try {
        const lectures = await Lecture.find({}).sort({ createdAt: -1 });
        res.render('dashboard', { title: 'Dashboard', lectures });
    } catch (err) {
        res.render('error', { title: 'Error', message: 'Could not load lectures.' });
    }
};

// ── GET /lectures/:id ─────────────────────────────────────────
const getLecture = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id);
        if (!lecture) return res.status(404).render('error', { title: '404', message: 'Lecture not found.' });
        res.render('lecture', { title: `${lecture.title} — Results`, lecture });
    } catch (err) {
        res.render('error', { title: 'Error', message: 'Could not load lecture.' });
    }
};

// ── POST /delete-lecture/:id ──────────────────────────────────
const deleteLecture = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id);
        if (!lecture) return res.status(404).render('error', { title: '404', message: 'Lecture not found.' });
        try {
            const abs = path.join(__dirname, '..', lecture.audioPath);
            if (fs.existsSync(abs)) fs.unlinkSync(abs);
        } catch (_) { }
        await Lecture.findByIdAndDelete(req.params.id);
        res.redirect('/lectures');
    } catch (err) {
        res.render('error', { title: 'Error', message: err.message });
    }
};

// ── GET /stats ────────────────────────────────────────────────
const getStats = async (req, res) => {
    try {
        const [total, bySubject, byDifficulty, byStatus, byLanguage, wordStats] = await Promise.all([
            Lecture.countDocuments(),
            Lecture.aggregate([{ $group: { _id: '$subject', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            Lecture.aggregate([{ $match: { difficulty: { $ne: '' } } }, { $group: { _id: '$difficulty', count: { $sum: 1 } } }]),
            Lecture.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
            Lecture.aggregate([{ $group: { _id: '$language', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            Lecture.aggregate([{
                $project: {
                    wordCount: {
                        $cond: [
                            { $gt: [{ $strLenCP: { $ifNull: ['$transcript', ''] } }, 0] },
                            { $size: { $split: ['$transcript', ' '] } },
                            0,
                        ],
                    },
                },
            }, { $group: { _id: null, total: { $sum: '$wordCount' } } }]),
        ]);

        const totalWords = wordStats[0] ? wordStats[0].total : 0;
        const done = byStatus.find(s => s._id === 'done');
        const doneCount = done ? done.count : 0;

        res.render('stats', {
            title: 'Statistics',
            total, bySubject, byDifficulty, byStatus, byLanguage, totalWords, doneCount,
        });
    } catch (err) {
        res.render('error', { title: 'Error', message: 'Could not load statistics.' });
    }
};

// ── API: GET /api/lecture-status/:id ─────────────────────────
const getLectureStatus = async (req, res) => {
    try {
        const l = await Lecture.findById(req.params.id).select('status');
        if (!l) return res.status(404).json({ error: 'Not found' });
        res.json({ status: l.status });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// ── API: POST /api/chat-lecture/:id ──────────────────────────
const chatLecture = async (req, res) => {
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required.' });
    try {
        const l = await Lecture.findById(req.params.id).select('transcript status');
        if (!l || l.status !== 'done') return res.status(400).json({ error: 'Not processed yet.' });
        const reply = await chatWithLecture(l.transcript, message.trim());
        res.json({ reply });
    } catch (err) {
        const status = err?.status === 413 ? 413 : 500;
        res.status(status).json({ error: friendlyMessage(err) });
    }
};

// ── API: POST /api/star/:id — toggle starred ─────────────────
const toggleStar = async (req, res) => {
    try {
        const l = await Lecture.findById(req.params.id).select('starred');
        if (!l) return res.status(404).json({ error: 'Not found' });
        l.starred = !l.starred;
        await l.save();
        res.json({ starred: l.starred });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// ── API: POST /api/notes/:id — save personal notes ───────────
const saveNotes = async (req, res) => {
    try {
        const { notes } = req.body;
        await Lecture.findByIdAndUpdate(req.params.id, { notes: notes || '' });
        res.json({ saved: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
};

// ── API: POST /api/explain-simple/:id — ELI5 ─────────────────
const explainLectureSimple = async (req, res) => {
    try {
        const l = await Lecture.findById(req.params.id).select('transcript status');
        if (!l || l.status !== 'done') return res.status(400).json({ error: 'Not processed yet.' });
        const explanation = await explainSimple(l.transcript);
        res.json({ explanation });
    } catch (err) {
        const status = err?.status === 413 ? 413 : 500;
        res.status(status).json({ error: friendlyMessage(err) });
    }
};

// ── GET /export-lecture/:id — JSON download ───────────────────
const exportJson = async (req, res) => {
    try {
        const l = await Lecture.findById(req.params.id).lean();
        if (!l) return res.status(404).send('Not found');
        const filename = `${l.title.replace(/[^a-z0-9]/gi, '_')}.json`;
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', 'application/json');
        res.send(JSON.stringify(l, null, 2));
    } catch (err) { res.status(500).send(err.message); }
};

// ── GET /export-transcript/:id — TXT download ────────────────
const exportTranscript = async (req, res) => {
    try {
        const l = await Lecture.findById(req.params.id).select('title transcript');
        if (!l) return res.status(404).send('Not found');
        const filename = `${l.title.replace(/[^a-z0-9]/gi, '_')}-transcript.txt`;
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.send(l.transcript || 'No transcript available.');
    } catch (err) { res.status(500).send(err.message); }
};

// ── API: POST /api/upload-audio — ESP32 / IoT device upload ──
const uploadFromDevice = async (req, res) => {
    const expectedKey = process.env.ESP32_API_KEY;
    if (expectedKey && expectedKey.trim() !== '') {
        const providedKey = req.headers['x-api-key'] || '';
        if (providedKey !== expectedKey.trim()) {
            return res.status(401).json({ error: 'Unauthorized: invalid API key.' });
        }
    }

    if (!req.file) {
        return res.status(400).json({ error: 'No audio file received. Send field name "audioFile".' });
    }

    // Refresh device online status on successful upload
    lastDevicePing = Date.now();

    const source   = (req.body.source || 'device').slice(0, 32);
    const language = (req.body.language || 'en').slice(0, 5);
    const subject  = (req.body.subject  || 'General').slice(0, 64);

    const now        = new Date();
    const dateStr    = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr    = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const autoTitle  = `${source.toUpperCase()} Recording — ${dateStr} ${timeStr}`;
    const title      = (req.body.title || autoTitle).trim().slice(0, 120);

    console.log(`[ESP32] Upload from ${source}: "${title}" (${req.file.size} bytes, lang=${language})`);

    try {
        const lecture = await Lecture.create({
            title, subject, language,
            audioPath : path.join('uploads', req.file.filename),
            status    : 'pending',
        });

        if (process.env.AUTO_PROCESS_ESP32 === 'true') {
            console.log(`[ESP32] Auto-processing lecture ${lecture._id}…`);
            (async () => {
                try {
                    lecture.status = 'processing';
                    await lecture.save();
                    const abs = path.join(__dirname, '..', lecture.audioPath);
                    const transcript = await transcribeAudio(abs, lecture.language || 'en');
                    lecture.transcript = transcript;
                    const ins = await generateLectureInsights(transcript);
                    Object.assign(lecture, ins);
                    lecture.status = 'done';
                    await lecture.save();
                    console.log(`[ESP32] Auto-processing complete for ${lecture._id}`);
                } catch (err) {
                    console.error(`[ESP32] Auto-processing failed for ${lecture._id}:`, err.message);
                    await Lecture.findByIdAndUpdate(lecture._id, { status: 'error' }).catch(() => {});
                }
            })();
        }

        return res.status(201).json({
            success: true, lectureId: lecture._id, title: lecture.title,
            status: lecture.status, autoProcess: process.env.AUTO_PROCESS_ESP32 === 'true',
            viewUrl: `/lectures/${lecture._id}`
        });
    } catch (err) {
        console.error('[ESP32] Upload error:', err.message);
        return res.status(500).json({ error: err.message || 'Upload failed.' });
    }
};

// ── API: POST /api/device/command ────────────────────────────
// Called by web UI to set the next action for the ESP32
let currentDeviceStatus = 'idle'; // 'idle', 'recording', 'finalizing'
let currentDeviceMeta = { title: '', subject: 'General', language: 'en' };
let lastSavedWav = null; // Stores the last finalized WAV file path for manual upload

const sendCommand = (req, res) => {
    const { action, title, subject, language } = req.body;
    console.log(`\n🎮 [Command] UI requested: ${action.toUpperCase()}`);
    if (action === 'start') {
        currentDeviceStatus = 'recording';
        currentDeviceMeta = { title: title || '', subject: subject || 'General', language: language || 'en' };
        lastSavedWav = null;
        Object.keys(activeStreams).forEach(id => delete activeStreams[id]);
        return res.json({ success: true, command: 'start' });
    } else if (action === 'stop') {
        if (Object.keys(activeStreams).length > 0 || currentDeviceStatus === 'recording') {
            currentDeviceStatus = 'finalizing';
            console.log(`   [State] Status changed to: FINALIZING`);
            // Auto-reset to idle after 10s if no final chunk arrives
            setTimeout(() => {
                if (currentDeviceStatus === 'finalizing') {
                    currentDeviceStatus = 'idle';
                    console.log(`   [State] Auto-reset to IDLE (no audio received)`);
                }
            }, 10000);
        } else {
            currentDeviceStatus = 'idle';
            console.log(`   [State] No active stream — reset to IDLE`);
        }
        return res.json({ success: true, command: 'stop' });
    }
    return res.status(400).json({ error: 'Invalid command' });
};

// ── API: POST /api/device/ping ───────────────────────────────
let lastDevicePing = 0;
const pingDevice = (req, res) => {
    lastDevicePing = Date.now();
    const mappedCmd = currentDeviceStatus === 'finalizing' ? 'stop' : currentDeviceStatus;
    res.json({ success: true, command: mappedCmd });
};

// ── API: GET /api/device/status ──────────────────────────────
const getDeviceStatus = (req, res) => {
    const isOnline = (Date.now() - lastDevicePing) < 45000;
    res.json({
        online: isOnline, lastPing: lastDevicePing,
        status: currentDeviceStatus,
        command: currentDeviceStatus === 'finalizing' ? 'stop' : currentDeviceStatus,
        apiKey: process.env.ESP32_API_KEY || '',
        autoProcess: process.env.AUTO_PROCESS_ESP32 === 'true'
    });
};

// ── GET /api/device/stream-status ────────────────────────────
const activeStreams = {};
const getStreamStatus = async (req, res) => {
    const streams = Object.keys(activeStreams).map(id => ({
        id,
        durationSeconds: Math.floor((Date.now() - activeStreams[id].startTime) / 1000),
        bytesReceived: activeStreams[id].totalLength
    }));
    const hasData = streams.some(s => s.bytesReceived > 0) || (lastSavedWav && fs.existsSync(lastSavedWav));
    res.json({
        isRecording: currentDeviceStatus === 'recording' || currentDeviceStatus === 'finalizing',
        isFinalizing: currentDeviceStatus === 'finalizing',
        wavReady: hasData,
        streams
    });
};

// ── ESP32 Audio Streaming Logic ──────────────────────────────
// ── API: POST /api/audio ─────────────────────────────────────
// This is the ONLY handler for /api/audio — no duplicates in server.js
const receiveRawAudio = async (req, res) => {
    const expectedKey = process.env.ESP32_API_KEY;
    if (expectedKey && expectedKey.trim() !== '') {
        const providedKey = req.headers['x-api-key'] || '';
        if (providedKey !== expectedKey.trim()) {
            return res.status(401).json({ error: 'Unauthorized: invalid API key.' });
        }
    }

    try {
        const streamId = req.headers['x-stream-id'] || req.query.streamId || 'default';
        const isFinal = req.headers['x-stream-final'] === 'true' || req.query.final === 'true';

        // Log receipt for debugging
        if (currentDeviceStatus === 'idle' && !isFinal && !activeStreams[streamId]) {
             console.log(`📡 [Smart Mic] Initialized recording state via incoming audio chunk (Stream: ${streamId})`);
             currentDeviceStatus = 'recording';
        }

        if (!activeStreams[streamId]) {
            activeStreams[streamId] = { chunks: [], totalLength: 0, startTime: Date.now() };
            console.log(`\n📡 [Smart Mic] New audio stream started: ${streamId}`);
        }

        let audioData = null;
        if (Buffer.isBuffer(req.body) && req.body.length > 0) {
            audioData = req.body;
        } else if (req.body && req.body.length > 0) {
            // If express.raw() worked but somehow not detected as Buffer
            audioData = Buffer.from(req.body);
        } else if (req.body && Array.isArray(req.body.audio)) {
            const samples = req.body.audio;
            audioData = Buffer.alloc(samples.length * 2); 
            for (let i = 0; i < samples.length; i++) {
                let val = Math.max(-32768, Math.min(32767, samples[i]));
                audioData.writeInt16LE(val, i * 2);
            }
        } else if (req.body && typeof req.body.audio === 'number') {
            audioData = Buffer.alloc(2);
            let val = Math.max(-32768, Math.min(32767, req.body.audio));
            audioData.writeInt16LE(val, 0);
        }

        if (audioData && audioData.length > 0) {
            activeStreams[streamId].chunks.push(audioData);
            activeStreams[streamId].totalLength += audioData.length;
            console.log(`🎤 [Smart Mic] Audio chunk received — ${audioData.length} bytes (total: ${(activeStreams[streamId].totalLength / 1024).toFixed(1)} KB)`);
        }

        if (isFinal) {
            const totalBytes = activeStreams[streamId].totalLength;
            const durationSecs = ((Date.now() - activeStreams[streamId].startTime) / 1000).toFixed(1);
            console.log(`\n🛑 [Smart Mic] Finalizing stream "${streamId}" — ${(totalBytes / 1024).toFixed(1)} KB over ${durationSecs}s`);

            if (totalBytes === 0) {
                delete activeStreams[streamId];
                console.warn(`⚠️  [Smart Mic] Stream was empty, nothing to process.`);
                return res.status(400).json({ error: 'Audio stream was empty' });
            }

            const completeRawAudio = Buffer.concat(activeStreams[streamId].chunks);
            const rawFilePath = path.join(__dirname, '..', 'uploads', 'esp32_streams', `${streamId}-${Date.now()}.raw`);
            const wavFilePath = rawFilePath.replace('.raw', '.wav');
            fs.writeFileSync(rawFilePath, completeRawAudio);

            const waveHeader = createWavHeader(completeRawAudio.length, 16000, 1, 16);
            const finalWavBuffer = Buffer.concat([waveHeader, completeRawAudio]);
            fs.writeFileSync(wavFilePath, finalWavBuffer);

            fs.unlinkSync(rawFilePath);
            delete activeStreams[streamId];
            console.log(`💾 [Smart Mic] WAV file saved: ${path.basename(wavFilePath)} (${(finalWavBuffer.length / 1024).toFixed(1)} KB)`);

            currentDeviceStatus = 'idle';
            lastSavedWav = wavFilePath; // Store for manual upload
            console.log(`📦 [Smart Mic] Recording ready for upload. Waiting for user to click Upload & Process...`);

            return res.status(200).json({ 
                status: "success", message: "Audio saved. Click Upload to process.",
                file: path.basename(wavFilePath), wavReady: true, command: 'idle' 
            });
        }
        // For an active stream, any state other than 'recording' means the ESP32 should STOP
        const mappedCmd = currentDeviceStatus === 'recording' ? 'recording' : 'stop';
        
        if (mappedCmd === 'stop') {
            console.log(`🎯 [Smart Mic] Sending STOP signal in chunk response for stream: ${streamId} (Current Status: ${currentDeviceStatus.toUpperCase()})`);
        }
        
        return res.status(200).json({ status: "chunk_received", length: audioData ? audioData.length : 0, command: mappedCmd });
    } catch (err) {
        console.error('❌ [Smart Mic] Error processing audio chunk:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
};

function createWavHeader(dataLength, sampleRate, numChannels, bitsPerSample) {
    const header = Buffer.alloc(44);
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);

    header.write('RIFF', 0); header.writeUInt32LE(36 + dataLength, 4);
    header.write('WAVE', 8); header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20);
    header.writeUInt16LE(numChannels, 22); header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28); header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34); header.write('data', 36);
    header.writeUInt32LE(dataLength, 40);

    return header;
}

async function createAndProcessLectureBackground(wavFilePath, title, subject, language) {
    try {
        console.log(`\n🧠 [AI Pipeline] Step 1/4 — Creating lecture record in MongoDB...`);
        const lecture = await Lecture.create({
            title: title, subject: subject || 'ESP32 Streaming', language: language || 'en',
            audioPath: path.join('uploads', 'esp32_streams', path.basename(wavFilePath)), status: 'processing',
        });
        console.log(`✅ [AI Pipeline] Step 1/4 — Lecture created: "${title}" (ID: ${lecture._id})`);

        console.log(`🎙️  [AI Pipeline] Step 2/4 — Starting transcription (${language || 'en'})...`);
        const transcript = await transcribeAudio(wavFilePath, lecture.language);
        lecture.transcript = transcript;
        console.log(`✅ [AI Pipeline] Step 2/4 — Transcription complete (${transcript.split(' ').length} words)`);

        console.log(`📊 [AI Pipeline] Step 3/4 — Generating AI insights (summary, flashcards, quiz, etc.)...`);
        const ins = await generateLectureInsights(transcript);
        Object.assign(lecture, ins);
        console.log(`✅ [AI Pipeline] Step 3/4 — Insights generated successfully`);

        lecture.status = 'done';
        await lecture.save();
        console.log(`🎉 [AI Pipeline] Step 4/4 — Lecture saved to MongoDB! View at /lectures/${lecture._id}`);
        console.log(`════════════════════════════════════════════════════════`);
    } catch (err) {
        console.error(`❌ [AI Pipeline] Background processing FAILED:`, err.message || err);
    }
}

// ── API: POST /api/device/process ────────────────────────────
// Mirrors the Web Mic "Save & Upload Lecture" flow exactly:
//   1. Finalize any active audio stream → save WAV
//   2. Create Lecture record with status: 'pending'
//   3. Redirect to /lectures (dashboard) where user clicks Process
const processLastRecording = async (req, res) => {
    try {
        const title = req.body.title || currentDeviceMeta.title || `Smart Mic ${new Date().toLocaleTimeString()}`;
        const subject = req.body.subject || currentDeviceMeta.subject || 'General';
        const language = req.body.language || currentDeviceMeta.language || 'en';

        let wavFilePath = lastSavedWav;

        // If there's an active stream in memory, finalize it now
        const streamIds = Object.keys(activeStreams);
        if (streamIds.length > 0) {
            const streamId = streamIds[0];
            const stream = activeStreams[streamId];
            console.log(`\n📦 [Upload] Finalizing active stream "${streamId}" (${(stream.totalLength / 1024).toFixed(1)} KB)...`);

            if (stream.totalLength > 0) {
                const completeRawAudio = Buffer.concat(stream.chunks);
                const rawFilePath = path.join(__dirname, '..', 'uploads', 'esp32_streams', `${streamId}-${Date.now()}.raw`);
                wavFilePath = rawFilePath.replace('.raw', '.wav');
                fs.writeFileSync(rawFilePath, completeRawAudio);

                const waveHeader = createWavHeader(completeRawAudio.length, 16000, 1, 16);
                const finalWavBuffer = Buffer.concat([waveHeader, completeRawAudio]);
                fs.writeFileSync(wavFilePath, finalWavBuffer);
                fs.unlinkSync(rawFilePath);
                console.log(`💾 [Upload] WAV file saved: ${path.basename(wavFilePath)} (${(finalWavBuffer.length / 1024).toFixed(1)} KB)`);
            }
            delete activeStreams[streamId];
        }

        currentDeviceStatus = 'idle';

        if (!wavFilePath || !fs.existsSync(wavFilePath)) {
            return res.status(400).json({ error: 'No recording available. Please record first.' });
        }

        lastSavedWav = null;

        // ── Create lecture and auto-process immediately ──────────
        const lecture = await Lecture.create({
            title: title.trim(),
            subject: subject || 'General',
            language: language || 'en',
            audioPath: path.join('uploads', 'esp32_streams', path.basename(wavFilePath)),
            status: 'pending',
        });
        console.log(`✅ [Upload] Lecture created: "${title}" (ID: ${lecture._id})`);

        // Auto-process in background — same pipeline as web mic
        const io = req.app.get('io');
        (async () => {
            try {
                await Lecture.findByIdAndUpdate(lecture._id, { status: 'processing' });
                if (io) io.emit('lecture:status', { id: lecture._id.toString(), status: 'processing' });

                const abs = path.join(__dirname, '..', lecture.audioPath);
                console.log(`[ESP32 Upload] Transcribing...`);
                const transcript = await transcribeAudio(abs, lecture.language || 'en');
                console.log(`[ESP32 Upload] Transcript: ${transcript.split(' ').length} words`);

                const ins = await generateLectureInsights(transcript);
                await Lecture.findByIdAndUpdate(lecture._id, { transcript, ...ins, status: 'done' });

                if (io) io.emit('lecture:done', {
                    id: lecture._id.toString(),
                    title: lecture.title,
                    subject: lecture.subject,
                    summary: ins.summary,
                    status: 'done',
                });
                console.log(`[ESP32 Upload] ✅ Done: ${lecture._id}`);
            } catch (err) {
                console.error(`[ESP32 Upload] ❌ Failed:`, err.message);
                await Lecture.findByIdAndUpdate(lecture._id, { status: 'error' }).catch(() => {});
                if (io) io.emit('lecture:status', { id: lecture._id.toString(), status: 'error' });
            }
        })();

        return res.json({ success: true, lectureId: lecture._id });
    } catch (err) {
        console.error('❌ [Upload] Error:', err);
        res.status(500).json({ error: 'Upload failed: ' + (err.message || 'Unknown error') });
    }
};


// ── API: POST /api/lecture/upload-live — Raspberry Pi upload ─
const uploadLive = async (req, res) => {
    const io = req.app.get('io');

    // Optional API key check
    const expectedKey = process.env.PI_API_KEY;
    if (expectedKey && expectedKey.trim() !== '') {
        const provided = req.headers['x-api-key'] || '';
        if (provided !== expectedKey.trim())
            return res.status(401).json({ error: 'Unauthorized: invalid API key.' });
    }

    if (!req.file)
        return res.status(400).json({ error: 'No audio file received.' });

    const source   = (req.body.source   || 'raspberry-pi').slice(0, 32);
    const language = (req.body.language || 'en').slice(0, 5);
    const subject  = (req.body.subject  || 'General').slice(0, 64);
    const now      = new Date();
    const autoTitle = `${source} — ${now.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})} ${now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}`;
    const title    = (req.body.title || autoTitle).trim().slice(0, 120);

    console.log(`[Pi] Upload: "${title}" (${req.file.size} bytes)`);

    // Emit "uploading" status immediately so dashboard updates
    if (io) io.emit('lecture:new', { title, subject, status: 'pending' });

    try {
        const lecture = await Lecture.create({
            title, subject, language,
            audioPath: path.join('uploads', req.file.filename),
            status: 'processing',
        });

        if (io) io.emit('lecture:status', { id: lecture._id.toString(), status: 'processing', title });

        // Run AI pipeline in background — respond immediately so Pi isn't blocked
        (async () => {
            try {
                const abs = path.join(__dirname, '..', lecture.audioPath);
                const transcript = await transcribeAudio(abs, lecture.language || 'en');
                lecture.transcript = transcript;
                const ins = await generateLectureInsights(transcript);
                Object.assign(lecture, ins);
                lecture.status = 'done';
                await lecture.save();
                console.log(`[Pi] Processing complete: ${lecture._id}`);
                if (io) io.emit('lecture:done', {
                    id: lecture._id.toString(),
                    title: lecture.title,
                    subject: lecture.subject,
                    summary: lecture.summary,
                    status: 'done',
                });
            } catch (err) {
                console.error(`[Pi] Processing failed:`, err.message);
                await Lecture.findByIdAndUpdate(lecture._id, { status: 'error' }).catch(() => {});
                if (io) io.emit('lecture:status', { id: lecture._id.toString(), status: 'error' });
            }
        })();

        return res.status(201).json({
            success: true,
            lectureId: lecture._id,
            title: lecture.title,
            status: 'processing',
            viewUrl: `/lectures/${lecture._id}`,
        });
    } catch (err) {
        console.error('[Pi] Upload error:', err.message);
        return res.status(500).json({ error: err.message || 'Upload failed.' });
    }
};

// ── GET /quiz/:id — Interactive quiz page ─────────────────────
const getQuizPage = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id);
        if (!lecture) return res.status(404).render('error', { title: '404', message: 'Lecture not found.' });
        if (lecture.status !== 'done' || !lecture.quiz || lecture.quiz.length === 0)
            return res.redirect(`/lectures/${req.params.id}`);
        res.render('quiz', { title: `Quiz — ${lecture.title}`, lecture });
    } catch (err) {
        res.render('error', { title: 'Error', message: 'Could not load quiz.' });
    }
};

// ── GET /flashcards/:id — Flashcard study page ────────────────
const getFlashcardsPage = async (req, res) => {
    try {
        const lecture = await Lecture.findById(req.params.id);
        if (!lecture) return res.status(404).render('error', { title: '404', message: 'Lecture not found.' });
        if (lecture.status !== 'done' || !lecture.flashcards || lecture.flashcards.length === 0)
            return res.redirect(`/lectures/${req.params.id}`);
        res.render('flashcards', { title: `Flashcards — ${lecture.title}`, lecture });
    } catch (err) {
        res.render('error', { title: 'Error', message: 'Could not load flashcards.' });
    }
};

module.exports = {
    getHome, uploadLecture, processLecture, getDashboard, getLecture, deleteLecture,
    getStats, getLectureStatus, chatLecture, toggleStar, saveNotes, explainLectureSimple,
    exportJson, exportTranscript, uploadFromDevice, pingDevice, getDeviceStatus, receiveRawAudio,
    getStreamStatus, sendCommand, processLastRecording, uploadLive,
    getQuizPage, getFlashcardsPage
};
