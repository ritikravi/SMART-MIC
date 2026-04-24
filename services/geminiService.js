// ============================================================
// services/geminiService.js — Groq AI service
// ============================================================

const Groq = require('groq-sdk');

// Lazy init — ensures GROQ_API_KEY is loaded from .env before client is created
let _groq = null;
function groq() {
  if (!_groq) _groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  return _groq;
}

// ── Robust JSON extractor ─────────────────────────────────────
// Strips markdown fences, finds the first {...} block, and attempts
// to auto-close truncated JSON so a partial response doesn't crash.
function extractJSON(raw) {
  // Strip ```json ... ``` or ``` ... ```
  let text = raw.replace(/```json?\s*/gi, '').replace(/```/g, '').trim();

  // Find the outermost { ... }
  const start = text.indexOf('{');
  if (start === -1) throw new Error('No JSON object found in response');
  text = text.slice(start);

  // Try parsing as-is first
  try { return JSON.parse(text); } catch (_) {}

  // If truncated, try to auto-close open brackets/braces
  let open = 0;
  let inStr = false, escape = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (escape) { escape = false; continue; }
    if (c === '\\' && inStr) { escape = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === '{' || c === '[') open++;
    if (c === '}' || c === ']') open--;
  }
  // Append closing chars to fix truncation
  let fixed = text;
  // Remove trailing incomplete key/value (cut at last complete comma or brace)
  fixed = fixed.replace(/,\s*$/, '');
  // Close any open strings
  if (inStr) fixed += '"';
  // Close open brackets/braces
  const stack = [];
  inStr = false; escape = false;
  for (let i = 0; i < fixed.length; i++) {
    const c = fixed[i];
    if (escape) { escape = false; continue; }
    if (c === '\\' && inStr) { escape = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') stack.pop();
  }
  while (stack.length) fixed += stack.pop();

  return JSON.parse(fixed);
}

// ── Main lecture insight generation ──────────────────────────
async function generateLectureInsights(transcript) {
  // Truncate transcript to avoid 413 Request Entity Too Large from Groq
  const maxTranscriptLength = 25000; // Increased to handle larger lectures
  const truncatedTranscript = transcript.length > maxTranscriptLength
    ? transcript.substring(0, maxTranscriptLength) + '\n\n[Transcript truncated for processing]'
    : transcript;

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
${truncatedTranscript}`;

  try {
    console.log('🤖 Calling Groq API (llama-3.3-70b-versatile)...');
    const completion = await groq().chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 4096,
    });

    const raw = completion.choices[0].message.content.trim();
    const ins = extractJSON(raw);
    console.log('✅ Groq response received');

    return {
      summary: ins.summary || 'Summary not available.',
      difficulty: ins.difficulty || 'intermediate',
      mindmap: ins.mindmap || { topic: 'Lecture', subtopics: [] },
      keyConcepts: Array.isArray(ins.keyConcepts) ? ins.keyConcepts : [],
      questions: Array.isArray(ins.questions) ? ins.questions : [],
      keyFormulas: Array.isArray(ins.keyFormulas) ? ins.keyFormulas : [],
      flashcards: Array.isArray(ins.flashcards) ? ins.flashcards : [],
      quiz: Array.isArray(ins.quiz) ? ins.quiz : [],
      glossary: Array.isArray(ins.glossary) ? ins.glossary : [],
      actionItems: Array.isArray(ins.actionItems) ? ins.actionItems : [],
      relatedTopics: Array.isArray(ins.relatedTopics) ? ins.relatedTopics : [],
    };
  } catch (err) {
    if (err.error && err.error.error) {
      console.error('❌ Groq API error details:', err.error.error.message);
    } else {
      console.error('❌ Groq API error:', err.message);
    }
    const raw = err && err.error && err.error.error ? err.error.error.message : String(err?.message || err?.error?.message || '');
    const is413 = (err && (err.status === 413 || err.statusCode === 413 || err.error?.status === 413))
      || (/413|request_too_large|Request Entity Too Large|invalid_request_error/i.test(raw) && raw.includes('too large'))
      || (raw.includes('"code"') && raw.includes('request_too_large'));
    if (is413) throw new Error('Lecture content is too long for the AI. Try a shorter recording or a smaller transcript.');
    const isRateLimit = raw.includes('Rate limit') || raw.includes('rate_limit') || raw.includes('tokens per day') || raw.includes('TPD');
    if (isRateLimit) throw new Error('Groq API daily token limit reached. Please wait a few minutes and try again, or use a different API key.');
    throw new Error(`Failed to generate lecture insights: ${raw.length > 200 ? raw.slice(0, 200) + '…' : raw}`);
  }
}

// ── Chat with a specific lecture ──────────────────────────────
async function chatWithLecture(transcript, userMessage) {
  const maxTranscriptLength = 25000;
  const truncatedTranscript = transcript.length > maxTranscriptLength
    ? transcript.substring(0, maxTranscriptLength) + '\n\n[Transcript truncated]'
    : transcript;

  try {
    const completion = await groq().chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'system',
          content: `You are a helpful tutor. Answer questions based ONLY on this lecture transcript.
Be concise and educational.

TRANSCRIPT:
${truncatedTranscript}`,
        },
        { role: 'user', content: userMessage },
      ],
      temperature: 0.5,
      max_tokens: 1000,
    });
    return completion.choices[0].message.content.trim();
  } catch (err) {
    const raw = err && err.error && err.error.error ? err.error.error.message : String(err.message || err.error?.message || '');
    const is413 = err.status === 413 || (/request_too_large|Request Entity Too Large/i.test(raw) && raw.includes('too large'));
    if (is413) throw new Error('Content too long for the AI. Try asking about a specific part of the lecture.');
    throw err;
  }
}

// ── Explain Like I'm 5 ────────────────────────────────────────
async function explainSimple(transcript) {
  const maxLen = 25000;
  const text = transcript.length > maxLen ? transcript.substring(0, maxLen) + '\n\n[Truncated]' : transcript;
  try {
    const completion = await groq().chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'system',
          content: 'You are a friendly teacher explaining complex topics to a curious 10-year-old. Use simple words, fun analogies, and short sentences. Maximum 150 words.',
        },
        {
          role: 'user',
          content: `Explain the main idea of this lecture in simple terms:\n\n${text}`,
        },
      ],
      temperature: 0.7,
      max_tokens: 500,
    });
    return completion.choices[0].message.content.trim();
  } catch (err) {
    const raw = err && err.error && err.error.error ? err.error.error.message : String(err.message || err.error?.message || '');
    const is413 = err.status === 413 || (/request_too_large|Request Entity Too Large/i.test(raw) && raw.includes('too large'));
    if (is413) throw new Error('Lecture too long for this feature. Try a shorter recording.');
    throw err;
  }
}

// ── Live lecture: mini summary (every ~5 min of transcript) ───
// Input: portion of transcript. Output: concise bullet-point summary (small payload).
async function generateMiniSummary(transcriptPortion) {
  const maxLen = 3000;
  const text = transcriptPortion.length > maxLen
    ? transcriptPortion.substring(0, maxLen) + '\n\n[Truncated]'
    : transcriptPortion;
  if (!text.trim()) return '';

  const completion = await groq().chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [
      {
        role: 'system',
        content: 'You are an educational assistant. Respond with ONLY a concise bullet-point summary (5–8 bullets). No intro or outro. Use • for each bullet.',
      },
      {
        role: 'user',
        content: `Summarize this lecture segment in bullet points:\n\n${text}`,
      },
    ],
    temperature: 0.3,
    max_tokens: 600,
  });
  return (completion.choices[0].message.content || '').trim();
}

// ── Live lecture: final summary from all mini summaries (no full transcript) ───
// Input: array of mini summary strings. Output: structured notes (headings, key concepts, points, explanation).
async function generateFinalSummaryFromMiniSummaries(miniSummariesArray) {
  const combined = (miniSummariesArray || []).filter(Boolean).join('\n\n---\n\n');
  if (!combined.trim()) {
    return {
      headings: [],
      keyConcepts: [],
      importantPoints: [],
      shortExplanation: 'No content was summarized yet.',
    };
  }

  const maxLen = 4000;
  const text = combined.length > maxLen ? combined.substring(0, maxLen) + '\n\n[Truncated]' : combined;

  const completion = await groq().chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [
      {
        role: 'system',
        content: `You are an expert educational assistant. Respond with ONLY a valid JSON object (no markdown).
Schema: { "headings": ["H1","H2"], "keyConcepts": ["C1","C2"], "importantPoints": ["P1","P2"], "shortExplanation": "2-4 sentence overview" }`,
      },
      {
        role: 'user',
        content: `Create structured lecture notes from these section summaries. Output JSON only.\n\n${text}`,
      },
    ],
    temperature: 0.3,
    max_tokens: 2000,
  });

  const raw = (completion.choices[0].message.content || '').trim();
  try {
    const parsed = extractJSON(raw);
    return {
      headings: Array.isArray(parsed.headings) ? parsed.headings : [],
      keyConcepts: Array.isArray(parsed.keyConcepts) ? parsed.keyConcepts : [],
      importantPoints: Array.isArray(parsed.importantPoints) ? parsed.importantPoints : [],
      shortExplanation: typeof parsed.shortExplanation === 'string' ? parsed.shortExplanation : '',
    };
  } catch (_) {
    return {
      headings: [],
      keyConcepts: [],
      importantPoints: [],
      shortExplanation: raw.slice(0, 500) || 'Summary could not be parsed.',
    };
  }
}

module.exports = {
  generateLectureInsights,
  chatWithLecture,
  explainSimple,
  generateMiniSummary,
  generateFinalSummaryFromMiniSummaries,
};
