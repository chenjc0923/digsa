import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const ZAI_API_URL = process.env.ZAI_API_URL || 'https://api.z.ai/api/paas/v4/chat/completions';
const ZAI_MODEL = process.env.ZAI_MODEL || 'glm-4.6';
const PORT = process.env.PORT || 8080;

// Redirect root to the app for convenience.
app.get('/', (_req, res) => res.redirect('/syllabusmapper.html'));

// Lightweight health check for Cloud Run.
app.get('/healthz', (_req, res) => res.json({ ok: true }));

/**
 * Call the Z.AI chat completions API and return the parsed JSON object the
 * model was asked to produce. The API key is read from the environment on
 * every call and never leaves the server.
 */
async function callLLM({ system, user, signal }) {
  const apiKey = process.env.ZAI_API_KEY;
  if (!apiKey) {
    const err = new Error('Server is missing ZAI_API_KEY configuration.');
    err.statusCode = 500;
    err.code = 'CONFIG';
    throw err;
  }

  const res = await fetch(ZAI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: ZAI_MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal,
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`LLM request failed (${res.status}).`);
    err.statusCode = 502;
    err.code = 'UPSTREAM';
    err.detail = body.slice(0, 500);
    throw err;
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content ?? '';
  return parseJsonContent(content);
}

/** Defensively parse model output that should be JSON (strips code fences). */
function parseJsonContent(content) {
  let text = String(content).trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    const err = new Error('The AI returned a response that could not be parsed.');
    err.statusCode = 502;
    err.code = 'PARSE';
    throw err;
  }
}

/** Validate and normalize the incoming syllabus payload. */
function normalizeSyllabus(body) {
  const clean = (arr, fields) =>
    (Array.isArray(arr) ? arr : [])
      .map((item) => {
        const out = {};
        for (const f of fields) out[f] = String(item?.[f] ?? '').trim();
        return out;
      })
      .filter((item) => Object.values(item).some((v) => v.length > 0));

  const outcomes = clean(body?.outcomes, ['id', 'text']);
  const topics = clean(body?.topics, ['week', 'topic']);
  const assessments = clean(body?.assessments, ['id', 'title', 'weight']);
  const courseName = String(body?.courseName ?? '').trim() || 'Untitled course';

  if (outcomes.length === 0) throw badRequest('Add at least one learning outcome.');
  if (topics.length === 0) throw badRequest('Add at least one weekly topic.');
  if (assessments.length === 0) throw badRequest('Add at least one assessment.');

  return { courseName, outcomes, topics, assessments };
}

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'VALIDATION';
  return err;
}

/** Step 1 — build the alignment matrix mapping topics & assessments to outcomes. */
function buildMatrixPrompt(s) {
  const outcomes = s.outcomes.map((o) => `${o.id || '(LO)'}: ${o.text}`).join('\n');
  const topics = s.topics.map((t) => `Week ${t.week}: ${t.topic}`).join('\n');
  const assessments = s.assessments
    .map((a) => `${a.id || '(A)'}: ${a.title}${a.weight ? ` (${a.weight})` : ''}`)
    .join('\n');

  const user = `Course: ${s.courseName}

LEARNING OUTCOMES:
${outcomes}

WEEKLY TOPICS:
${topics}

ASSESSMENTS:
${assessments}

For every weekly topic and every assessment, decide which learning outcomes it
addresses and how strongly. Use "strength" values of "strong", "partial", or "none".
Return ONLY JSON with this exact shape:
{
  "topics": [{ "week": "1", "topic": "...", "outcomes": [{ "outcomeId": "LO1", "strength": "strong", "rationale": "..." }] }],
  "assessments": [{ "id": "A1", "title": "...", "outcomes": [{ "outcomeId": "LO1", "strength": "strong", "rationale": "..." }] }]
}`;

  return {
    system:
      'You are a curriculum design expert specializing in constructive alignment ' +
      'and Bloom\'s taxonomy. You map syllabus elements to learning outcomes precisely. ' +
      'You respond with strict JSON only — no prose, no code fences.',
    user,
  };
}

/** Step 2 — analyze the matrix for gaps, over-assessment, and coverage issues. */
function buildAnalysisPrompt(s, matrix) {
  const outcomes = s.outcomes.map((o) => `${o.id || '(LO)'}: ${o.text}`).join('\n');

  const user = `Course: ${s.courseName}

LEARNING OUTCOMES:
${outcomes}

ALIGNMENT MATRIX (produced in the previous step):
${JSON.stringify(matrix, null, 2)}

Analyze this matrix for constructive-alignment quality. Identify:
1. Coverage gaps — outcomes that are taught but never (or weakly) assessed.
2. Over-assessed outcomes — outcomes measured by a disproportionate number of assessments.
3. Coverage issues — outcomes barely covered in weekly topics, or topics/assessments aligned to no outcome.
For each finding give a severity ("critical", "minor", or "info"), a clear explanation, and an actionable suggestion.
Also give an overall constructive-alignment score from 0-100 and a one-sentence summary.
Return ONLY JSON with this exact shape:
{
  "score": 78,
  "summary": "...",
  "gaps": [{ "title": "...", "severity": "critical", "outcomeIds": ["LO5"], "explanation": "...", "suggestion": "..." }],
  "overAssessed": [{ "outcomeId": "LO2", "assessmentCount": 4, "explanation": "...", "suggestion": "..." }],
  "wellAligned": [{ "outcomeId": "LO1", "note": "..." }]
}`;

  return {
    system:
      'You are a curriculum design expert. You critique constructive alignment ' +
      'rigorously and constructively. You respond with strict JSON only.',
    user,
  };
}

// POST /api/syllabusmapper — two-step alignment + gap analysis.
app.post('/api/syllabusmapper', async (req, res) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);

  try {
    const syllabus = normalizeSyllabus(req.body);

    // Step 1: alignment matrix.
    const matrixPrompts = buildMatrixPrompt(syllabus);
    const matrix = await callLLM({ ...matrixPrompts, signal: controller.signal });

    // Step 2: gap / over-assessment / coverage analysis over the matrix.
    const analysisPrompts = buildAnalysisPrompt(syllabus, matrix);
    const analysis = await callLLM({ ...analysisPrompts, signal: controller.signal });

    res.json({ courseName: syllabus.courseName, matrix, analysis });
  } catch (err) {
    const status = err.statusCode || 500;
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'The AI request timed out. Please try again.' });
    }
    console.error(`[syllabusmapper] ${err.code || 'ERROR'}: ${err.message}`, err.detail || '');
    res.status(status).json({ error: err.message || 'Unexpected server error.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.listen(PORT, () => {
  console.log(`SyllabusMapper listening on port ${PORT}`);
});
