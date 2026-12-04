const GROQ_URL = "https://api.groq.com/openai/v1";

const PREFERRED_MODELS = [
  process.env.GROQ_MODEL,
  "llama-3.1-8b-instant",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "qwen/qwen3-32b"
].filter(Boolean);

const NON_CHAT = /whisper|tts|guard|playai|orpheus|embed/i;

let availableModels = null;

async function loadAvailableModels() {
  if (availableModels) return;
  try {
    const res = await fetch(`${GROQ_URL}/models`, {
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` }
    });
    const data = await res.json();
    if (res.ok) {
      availableModels = data.data
        .map((m) => m.id)
        .filter((id) => !NON_CHAT.test(id));
    }
  } catch (err) {
    console.error("Model list fetch failed:", err.message);
  }
}

function getCandidateModels() {
  const unique = [...new Set(PREFERRED_MODELS)];
  if (!availableModels || availableModels.length === 0) return unique;
  const usable = unique.filter((m) => availableModels.includes(m));
  return usable.length > 0 ? usable : availableModels;
}

// Best-effort cache (serverless instance reuse par hi kaam karta hai)
const responseCache = new Map();
const CACHE_TTL = 60 * 60 * 1000;

function getCachedReply(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL) {
    responseCache.delete(key);
    return null;
  }
  return entry.reply;
}

function setCachedReply(key, reply) {
  if (responseCache.size >= 200) {
    responseCache.delete(responseCache.keys().next().value);
  }
  responseCache.set(key, { reply, timestamp: Date.now() });
}

async function callGroq(model, systemPrompt, userMessage) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  const body = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage }
    ],
    temperature: 0.6,
    max_tokens: /gpt-oss|qwen3/i.test(model) ? 1000 : 200
  };

  if (/gpt-oss/i.test(model)) body.reasoning_effort = "low";

  try {
    const response = await fetch(`${GROQ_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const data = await response.json();
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timeout);
  }
}

function isModelProblem(status, data) {
  const msg = data?.error?.message || "";
  const code = data?.error?.code || "";
  return (
    [400, 403, 404].includes(status) &&
    (/model/i.test(msg) || /model/i.test(code))
  );
}

function cleanReply(text) {
  if (!text) return "";
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_#`]/g, "")
    .trim();
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const { message, language } = req.body || {};

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Please provide a voice command." });
    }

    if (!process.env.GROQ_API_KEY) {
      return res.status(500).json({ error: "Groq API key is missing." });
    }

    const cleanMessage = message.trim();
    const langCode = language || "hi-IN";
    const cacheKey = `${langCode}:${cleanMessage.toLowerCase()}`;

    const cached = getCachedReply(cacheKey);
    if (cached) return res.json({ reply: cached, cached: true });

    const isHindiMode = langCode === "hi-IN";

    const systemPrompt = `You are Orbit, a fast, smart, and friendly AI voice assistant for a school project.
Rules:
- Keep answers very short (1 to 2 sentences max) and natural for speech.
- ${
      isHindiMode
        ? "Understand Hindi, Urdu, and English. Reply in simple, everyday spoken Hindi/Urdu using Hindi Devanagari script (e.g., 'मैं आपकी कैसे मदद कर सकता हूँ?') so the Hindi voice synthesizer speaks naturally."
        : "Reply in clear, natural English."
    }
- Never use emojis, markdown, asterisks, or bullet points.
- Be polite and helpful.`;

    await loadAvailableModels();

    let lastError = "AI request failed.";
    let lastStatus = 500;

    for (const model of getCandidateModels()) {
      try {
        const { ok, status, data } = await callGroq(
          model,
          systemPrompt,
          cleanMessage
        );

        if (!ok) {
          lastError = data?.error?.message || "AI request failed.";
          lastStatus = status;
          console.warn(`[${model}] failed (${status}): ${lastError}`);
          if (isModelProblem(status, data)) continue;
          if (status === 429 || status >= 500) continue;
          break;
        }

        const reply = cleanReply(data.choices?.[0]?.message?.content);
        if (!reply) {
          lastError = "AI returned an empty response.";
          continue;
        }

        setCachedReply(cacheKey, reply);
        return res.json({ reply, cached: false, model });
      } catch (err) {
        if (err.name === "AbortError") {
          lastError = "AI server took too long.";
          lastStatus = 504;
          continue;
        }
        throw err;
      }
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (error) {
    console.error("Server error:", error);
    return res
      .status(500)
      .json({ error: "Something went wrong. Please try again." });
  }
}