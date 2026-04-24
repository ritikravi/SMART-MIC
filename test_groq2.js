const Groq = require('groq-sdk');
require('dotenv').config();

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

async function testGroq() {
    const dummyTranscript = "This is a dummy transcript that repeats to make it longer. ".repeat(200);

    const systemPrompt = `You are an expert. Respond with JSON.`;
    const userPrompt = `Analyze this exactly. { "test": "ok" } \n\n${dummyTranscript}`;

    try {
        const completion = await groq.chat.completions.create({
            model: 'llama-3.3-70b-versatile',
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            temperature: 0.3,
            max_tokens: 2000,
        });
        console.log('Success!', completion.choices[0].message.content);
    } catch (err) {
        if (err.error && err.error.error) {
            console.error('Groq API Error details:', err.error.error.message, err.error.error.code, err.error.error.type);
        } else {
            console.error('Groq error:', err.message);
        }
    }
}

testGroq();
