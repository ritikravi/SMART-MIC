// ============================================================
// demo/test_esp32_stream.js
// Simulates an ESP32 INMP441 microphone sending audio chunks
// to POST /api/audio, then finalizing the stream.
// Run: node demo/test_esp32_stream.js
// ============================================================

const http = require('http');

const PORT = parseInt(process.env.PORT) || 3001;
const STREAM_ID = `demo_device_${Date.now()}`;

// Generate fake 16-bit PCM audio samples (1 second = 16000 samples)
function generateFakeSamples(count) {
    const samples = [];
    for (let i = 0; i < count; i++) {
        samples.push(Math.floor(Math.random() * 4000) - 2000);
    }
    return samples;
}

function post(path, body, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify(body);
        const options = {
            hostname: 'localhost',
            port: PORT,
            path,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data),
                'x-stream-id': STREAM_ID,
                ...extraHeaders
            }
        };
        const req = http.request(options, (res) => {
            let raw = '';
            res.on('data', d => raw += d);
            res.on('end', () => {
                try { resolve(JSON.parse(raw)); }
                catch (e) { resolve(raw); }
            });
        });
        req.on('error', reject);
        req.write(data);
        req.end();
    });
}

async function run() {
    console.log(`\n🎙️  Starting ESP32 stream simulation (id: ${STREAM_ID})`);
    console.log(`   → Server: http://localhost:${PORT}`);
    console.log(`   → Endpoint: POST /api/audio\n`);

    // chunk 1 — "2 seconds" of audio
    console.log('📦 Sending chunk 1 (16000 samples / 1 sec)...');
    const r1 = await post('/api/audio', { audio: generateFakeSamples(16000) });
    console.log('   Response:', r1);

    // chunk 2 — "2 more seconds"
    console.log('📦 Sending chunk 2 (16000 samples / 1 sec)...');
    const r2 = await post('/api/audio', { audio: generateFakeSamples(16000) });
    console.log('   Response:', r2);

    // chunk 3 with final flag — tells server to stitch + transcribe
    console.log('🏁 Sending final chunk + x-stream-final header...');
    const r3 = await post('/api/audio', { audio: generateFakeSamples(8000) }, { 'x-stream-final': 'true' });
    console.log('   Response:', r3);

    if (r3.status === 'success') {
        console.log('\n✅ Stream finalized! Server is processing WAV → Whisper → Gemini in the background.');
        console.log('   Check your dashboard at http://localhost:' + PORT + '/lectures');
    } else {
        console.log('\n⚠️  Unexpected response. Check the Node server console for more details.');
    }
}

run().catch(err => {
    console.error('❌ Test failed:', err.message);
});
