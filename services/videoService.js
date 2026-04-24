// ============================================================
// services/videoService.js
// Calls the Python video generation pipeline via child_process.
// Fully isolated — no changes to any existing service.
// ============================================================

const { spawn }  = require('child_process');
const path       = require('path');
const fs         = require('fs');

const PYTHON_SCRIPT = path.join(__dirname, 'video', 'generate_video.py');
const OUTPUT_DIR    = path.join(__dirname, 'video', 'temp', 'output');

/**
 * generateVideo
 * @param {string} summary    - Lecture summary text
 * @param {string} lectureId  - MongoDB lecture _id (used for temp file namespacing)
 * @returns {Promise<string>} - Absolute path to the generated MP4
 */
function generateVideo(summary, lectureId) {
    return new Promise((resolve, reject) => {
        if (!summary || !summary.trim()) {
            return reject(new Error('Summary is required to generate a video.'));
        }

        // Ensure output dir exists
        fs.mkdirSync(OUTPUT_DIR, { recursive: true });

        const outputPath = path.join(OUTPUT_DIR, `lecture_${lectureId}_${Date.now()}.mp4`);

        const args = [
            PYTHON_SCRIPT,
            '--summary',    summary,
            '--output',     outputPath,
            '--lecture_id', lectureId,
        ];

        console.log(`🎬 [VideoGen] Starting pipeline for lecture ${lectureId}...`);

        const proc = spawn('python3', args, {
            env: { ...process.env },  // pass GROQ_API_KEY through
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';

        proc.stdout.on('data', (chunk) => {
            const line = chunk.toString();
            stdout += line;
            // Forward progress lines to console
            line.split('\n').filter(Boolean).forEach(l => {
                if (!l.startsWith('{')) console.log(`   [Python] ${l}`);
            });
        });

        proc.stderr.on('data', (chunk) => {
            stderr += chunk.toString();
        });

        proc.on('close', (code) => {
            // The Python script prints a final JSON line on success or error
            const jsonLine = stdout.split('\n').reverse().find(l => l.trim().startsWith('{'));

            if (jsonLine) {
                try {
                    const result = JSON.parse(jsonLine.trim());
                    if (result.error) {
                        return reject(new Error(result.error));
                    }
                    if (result.success && result.output) {
                        console.log(`🎬 [VideoGen] ✅ Done: ${path.basename(result.output)}`);
                        return resolve(result.output);
                    }
                } catch (_) { /* fall through */ }
            }

            if (code !== 0) {
                const errMsg = stderr.slice(-500) || `Python exited with code ${code}`;
                console.error(`🎬 [VideoGen] ❌ Failed:\n${errMsg}`);
                return reject(new Error(`Video generation failed: ${errMsg.slice(0, 200)}`));
            }

            reject(new Error('Video generation completed but output path is unknown.'));
        });

        proc.on('error', (err) => {
            if (err.code === 'ENOENT') {
                return reject(new Error(
                    'python3 not found. Install Python 3 and run: pip install -r services/video/requirements.txt'
                ));
            }
            reject(err);
        });
    });
}

module.exports = { generateVideo };


const STRUCTURED_SCRIPT = path.join(__dirname, 'video', 'generate_structured_video.py');

/**
 * generateStructuredVideo
 * @param {string} summary   - Lecture summary text
 * @param {string} lectureId - MongoDB lecture _id
 * @returns {Promise<string>} - Absolute path to generated MP4
 */
function generateStructuredVideo(summary, lectureId) {
    return new Promise((resolve, reject) => {
        if (!summary || !summary.trim())
            return reject(new Error('Summary is required.'));

        fs.mkdirSync(OUTPUT_DIR, { recursive: true });
        const outputPath = path.join(OUTPUT_DIR, `structured_${lectureId}_${Date.now()}.mp4`);

        const args = [
            STRUCTURED_SCRIPT,
            '--summary',    summary,
            '--output',     outputPath,
            '--lecture_id', lectureId,
        ];

        console.log(`🎬 [StructuredVideo] Starting pipeline for lecture ${lectureId}...`);

        const proc = spawn('python3', args, {
            env: { ...process.env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdout = '', stderr = '';

        proc.stdout.on('data', chunk => {
            const line = chunk.toString();
            stdout += line;
            line.split('\n').filter(Boolean).forEach(l => {
                if (!l.startsWith('{')) console.log(`   [StructuredVideo] ${l}`);
            });
        });

        proc.stderr.on('data', chunk => { stderr += chunk.toString(); });

        proc.on('close', code => {
            const jsonLine = stdout.split('\n').reverse().find(l => l.trim().startsWith('{'));
            if (jsonLine) {
                try {
                    const result = JSON.parse(jsonLine.trim());
                    if (result.error)   return reject(new Error(result.error));
                    if (result.success) return resolve(result.output);
                } catch (_) {}
            }
            if (code !== 0) {
                const msg = stderr.slice(-500) || `Python exited with code ${code}`;
                return reject(new Error(`Structured video failed: ${msg.slice(0, 200)}`));
            }
            reject(new Error('Structured video: output path unknown.'));
        });

        proc.on('error', err => {
            if (err.code === 'ENOENT')
                return reject(new Error('python3 not found. Install Python 3.'));
            reject(err);
        });
    });
}

module.exports = { generateVideo, generateStructuredVideo };
