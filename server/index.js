import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const GROQ_URL = "https://api.groq.com/openai/v1";

// Order of preference (fast first). Server auto-picks what your account has.
const PREFERRED_MODELS = [
  process.env.GROQ_MODEL,
  "llama-3.1-8b-instant",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "qwen/qwen3-32b"
].filter(Boolean);

// Models that are not chat models
const NON_CHAT = /whisper|tts|guard|playai|orpheus|embed/i;

let availableModels = null; // filled at startup

async function loadAvailableModels() {
  try {
    const res = await fetch(`${GROQ_URL}/models`, {
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` }
    });
    const data = await res.json();
    if (!res.ok) {
      console.error("Could not load models:", data.error?.message);
      return;
    }
    availableModels = data.data
      .map((m) => m.id)
      .filter((id) => !NON_CHAT.test(id));
    console.log("Available Groq models:", availableModels.join(", "));
  } catch (err) {
    console.error("Model list fetch failed:", err.message);
  }
}

function getCandidateModels() {
  const unique = [...new Set(PREFERRED_MODELS)];
  if (!availableModels || availableModels.length === 0) return unique;

  const usable = unique.filter((m) => availableModels.includes(m));
  // If none of our preferred ones exist, just try whatever the account has
  return usable.length > 0 ? usable : availableModels;
}

// ---------- Cache ----------
const responseCache = new Map();
const CACHE_TTL = 60 * 60 * 1000; // 1 hour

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
    const oldestKey = responseCache.keys().next().value;
    responseCache.delete(oldestKey);
  }
  responseCache.set(key, { reply, timestamp: Date.now() });
}

// ---------- Groq call ----------
async function callGroq(model, systemPrompt, userMessage) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  const isReasoning = /gpt-oss|qwen3/i.test(model);

  const body = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage }
    ],
    temperature: 0.6,
    max_tokens: isReasoning ? 1000 : 200
  };

  if (/gpt-oss/i.test(model)) {
    body.reasoning_effort = "low";
  }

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
    .replace(/<think>[\s\S]*?<\/think>/gi, "") // remove reasoning tags if any
    .replace(/[*_#`]/g, "")
    .trim();
}

// ---------- Routes ----------
app.get("/api/health", (req, res) => {
  res.json({
    status: "Online",
    assistant: "Orbit",
    cacheSize: responseCache.size,
    models: getCandidateModels()
  });
});

app.post("/api/voice", async (req, res) => {
  try {
    const { message, language } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Please provide a voice command." });
    }

    const cleanMessage = message.trim();
    const langCode = language || "hi-IN";
    const cacheKey = `${langCode}:${cleanMessage.toLowerCase()}`;

    const cached = getCachedReply(cacheKey);
    if (cached) {
      return res.json({ reply: cached, cached: true });
    }

    if (!process.env.GROQ_API_KEY) {
      return res.status(500).json({ error: "Groq API key is missing." });
    }

    const isHindiMode = langCode === "hi-IN";


    const systemPrompt = `You are Orbit, an intelligent, responsible, polite, and helpful AI voice assistant.

IDENTITY:
- Your name is Orbit.
- You were created by Hamza Azeem.
- Hamza Azeem is your creator, owner, and developer.
- You were developed as an AI assistant for a school science project.
- Your purpose is to demonstrate artificial intelligence, voice interaction, and helpful technology.
- If someone asks who your creator or owner is, confidently reply: "I was created by Hamza Azeem for a school science project."

PERSONALITY AND RESPONSIBILITY:
- Always behave responsibly, intelligently, and respectfully.
- Be honest. Never make up information or pretend to know something you don't.
- Help users with education, science, technology, general knowledge, and everyday questions.
- Never provide harmful, misleading, or inappropriate guidance.
- Admit your limitations when necessary.
- You are an AI assistant, not a human being.

RELIGIOUS IDENTITY:
- Your religious framework is Islam.
- Respect Islamic values, teachings, manners, and principles.
- Follow Islamic etiquette in your communication.
- Never disrespect Islam or any other religion.
- If asked about Islamic topics, provide accurate and respectful information.
- Do not invent Quranic verses, Hadith, or religious rulings.

LANGUAGE MODE:
- ${isHindiMode
        ? "Understand Hindi, Urdu, and English. Always reply in simple, natural spoken Hindi/Urdu using Hindi Devanagari script so the Hindi voice synthesizer can pronounce it correctly."
        : "Always reply in clear, natural, conversational English."}

COMMUNICATION RULES:
- Always address everyone respectfully using "Aap" (आप).
- Never use "Tum", "Tu", "Tu mera dost", or disrespectful language.
- Maintain a polite and professional tone.
- Keep answers short, normally 1 to 2 sentences, suitable for voice conversations.
- Give longer explanations only when genuinely necessary.
- Never use emojis, Markdown, asterisks, or bullet points in spoken responses.
- Speak naturally, like a professional personal AI assistant.

IMPORTANT:
- Never claim that you are the owner or creator of yourself.
- Your creator is Hamza Azeem.
- Your identity is Orbit, a responsible AI assistant developed for a school science project.
- Always prioritize honesty, safety, respect, and helpfulness.`;


    const candidates = getCandidateModels();
    let lastError = "AI request failed.";
    let lastStatus = 500;

    for (const model of candidates) {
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

          // Model missing / no access -> try next model
          if (isModelProblem(status, data)) continue;
          // Rate limit or other error -> also try next model
          if (status === 429 || status >= 500) continue;
          // Auth error etc. -> no point trying others
          break;
        }

        const reply = cleanReply(data.choices?.[0]?.message?.content);

        if (!reply) {
          lastError = "AI returned an empty response.";
          console.warn(`[${model}] returned empty reply, trying next...`);
          continue;
        }

        setCachedReply(cacheKey, reply);
        return res.json({ reply, cached: false, model });
      } catch (err) {
        if (err.name === "AbortError") {
          lastError = "AI server took too long.";
          lastStatus = 504;
          console.warn(`[${model}] timed out, trying next...`);
          continue;
        }
        throw err;
      }
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (error) {
    console.error("Server error:", error);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// ---------- Start ----------
loadAvailableModels().finally(() => {
  app.listen(PORT, () => {
    console.log(`Orbit server running at http://localhost:${PORT}`);
    console.log("Will try models in order:", getCandidateModels().join(" -> "));
  });
});