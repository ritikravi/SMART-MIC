const Groq = require('groq-sdk');
require('dotenv').config();

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

async function testGroq() {
    const dummyTranscript = "This is a dummy transcript that repeats to make it longer. ".repeat(200); // ~11,000 chars, ~2000 words. (Under 8000 tokens)
    console.log('Transcript length:', dummyTranscript.length, 'characters');

    const systemPrompt = `You are an expert educational AI assistant.
Always respond with ONLY a valid JSON object — no markdown, no explanation.`;

    const userPrompt = `Analyze this lecture and return a JSON object with this EXACT schema (all fields required):
{
  "summary": "3-5 sentence paragraph summary",
  "difficulty": "beginner | intermediate | advanced",
  "mindmap": {
    "topic": "Main topic",
    "subtopics": [
      { "topic": "Subtopic 1", "subtopics": [] },
      { "topic": "Subtopic 2", "subtopics": [] }
    ]
  },
  "keyConcepts": ["Concept 1","Concept 2","Concept 3"],
  "questions": ["Question 1?","Question 2?","Question 3?"],
  "keyFormulas": ["Formula 1","Formula 2"],
  "flashcards": [
    {"question":"Q1?","answer":"A1"},
    {"question":"Q2?","answer":"A2"},
    {"question":"Q3?","answer":"A3"}
  ],
  "quiz": [
    {"question":"Quiz Q1?","options":["A","B","C","D"],"answer":"A"},
    {"question":"Quiz Q2?","options":["A","B","C","D"],"answer":"B"},
    {"question":"Quiz Q3?","options":["A","B","C","D"],"answer":"C"}
  ],
  "glossary": [
    {"term":"Term 1","definition":"Definition 1"},
    {"term":"Term 2","definition":"Definition 2"},
    {"term":"Term 3","definition":"Definition 3"}
  ],
  "actionItems": [
    "Action/homework item 1",
    "Action/homework item 2"
  ],
  "relatedTopics": [
    "Related topic 1",
    "Related topic 2",
    "Related topic 3"
  ]
}

LECTURE TRANSCRIPT:
${dummyTranscript}`;

    try {
        const completion = await groq.chat.completions.create({
            model: 'llama3-8b-8192',
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            temperature: 0.3,
            max_tokens: 2000,
        });
        console.log('Success! Result length:', completion.choices[0].message.content.length);
    } catch (err) {
        console.error('Groq error:', err.status, err.message, err.error);
    }
}

testGroq();
