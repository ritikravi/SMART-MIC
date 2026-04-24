// ============================================================
// services/speechService.js — Groq Whisper STT
// ============================================================

const Groq = require('groq-sdk');
const fs = require('fs');
const path = require('path');

// Lazy init — ensures GROQ_API_KEY is loaded from .env before client is created
let _groq = null;
function getGroq() {
    if (!_groq) _groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    return _groq;
}

/**
 * transcribeAudio
 * @param {string} audioFilePath - absolute path to the audio file
 * @param {string} language      - BCP-47 language code e.g. 'en', 'ur', 'hi'
 */
async function transcribeAudio(audioFilePath, language = 'en') {
    if (!fs.existsSync(audioFilePath)) {
        throw new Error(`Audio file not found: ${audioFilePath}`);
    }

    const fileSize = fs.statSync(audioFilePath).size;
    const maxSize = 10 * 1024 * 1024; // 10MB — Groq Whisper limit to avoid 413
    if (fileSize > maxSize) {
        throw new Error(`Audio file too large: ${(fileSize / 1024 / 1024).toFixed(1)}MB. Maximum allowed is 10MB. Use a shorter recording.`);
    }

    console.log(`🎙️  Transcribing [${language}]: ${path.basename(audioFilePath)} (${(fileSize / 1024).toFixed(1)} KB)`);

    let transcription;
    try {
        transcription = await getGroq().audio.transcriptions.create({
            file: fs.createReadStream(audioFilePath),
            model: 'whisper-large-v3-turbo',
            response_format: 'text',
            language: language,
        });
    } catch (err) {
        const msg = String(err?.message || err?.error?.message || '');
        const is413 = err?.status === 413 || err?.statusCode === 413
            || /413|request_too_large|Request Entity Too Large|invalid_request_error/i.test(msg)
            || (msg.includes('"code"') && msg.includes('request_too_large'));
        if (is413) {
            throw new Error('Audio file is too large for the transcription service. Please use a recording under 10MB or shorten it.');
        }
        throw new Error(msg.length > 200 ? `Transcription failed: ${msg.slice(0, 200)}…` : `Transcription failed: ${msg}`);
    }

    const transcript = typeof transcription === 'string'
        ? transcription.trim()
        : (transcription.text || '').trim();

    if (!transcript) throw new Error('Whisper returned an empty transcript.');

    console.log(`✅ Transcription complete (${transcript.split(' ').length} words)`);
    return transcript;
}

/**
 * Transcribe a single chunk from file path (used by live lecture chunk upload).
 * Caller is responsible for creating/deleting the file.
 */
async function transcribeChunkFile(audioFilePath, language = 'en') {
    return transcribeAudio(audioFilePath, language);
}

module.exports = { transcribeAudio, transcribeChunkFile };
