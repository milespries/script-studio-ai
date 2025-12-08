import express from "express";
import cors from "cors";
import path from "path";
import dotenv from "dotenv";
import axios from "axios";

// Load .env only outside production
if (process.env.NODE_ENV !== "production") {
  dotenv.config({
    path: path.resolve(__dirname, "../../.env"),
  });
}

const app = express();

app.use(cors());
app.use(express.json());

type AiConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  mode: "demo" | "custom";
};

function getAiConfig(fromBody: { userApiKey?: string; userModel?: string }): AiConfig {
  const baseUrl =
    process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1";

  const trimmedKey = fromBody.userApiKey?.trim();
  const trimmedModel = fromBody.userModel?.trim();

  // Custom mode: user provides their own OpenRouter API key
  if (trimmedKey && trimmedKey.length > 0) {
    const model =
      trimmedModel && trimmedModel.length > 0
        ? trimmedModel
        : process.env.OPENROUTER_MODEL || "openai/gpt-5.1";

    return {
      apiKey: trimmedKey,
      baseUrl,
      model,
      mode: "custom",
    };
  }

  // Demo mode: use shared key + fixed model
  const sharedKey = process.env.OPENROUTER_API_KEY;
  if (!sharedKey) {
    throw new Error("Missing OPENROUTER_API_KEY for demo mode");
  }

  const demoModel =
    process.env.OPENROUTER_MODEL || "openai/gpt-4.1";

  return {
    apiKey: sharedKey,
    baseUrl,
    model: demoModel,
    mode: "demo",
  };
}

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/generate", async (req, res) => {
  const { prompt, lengthMinutes, userApiKey, userModel } = req.body as {
    prompt?: string;
    lengthMinutes?: number;
    userApiKey?: string;
    userModel?: string;
  };

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({ error: "prompt is required" });
  }

  let minutes = Number(lengthMinutes);
  if (Number.isNaN(minutes) || minutes < 1 || minutes > 10) {
    minutes = 3;
  }

  let config: AiConfig;
  try {
    config = getAiConfig({ userApiKey, userModel });
  } catch (err: any) {
    console.error("AI config error:", err.message);
    return res.status(500).json({ error: "Server not configured for AI" });
  }

  try {
    const systemPrompt = [
      "You are an AI script writer for social and short-form video content.",
      `Write a script for a video that is roughly ${minutes} minute(s) long.`,
      "Write it as a script the creator can read out loud.",
      "Do not include explanations, notes, or analysis.",
      "Only return the script text the creator should read.",
    ].join(" ");

    const response = await axios.post(
      `${config.baseUrl}/chat/completions`,
      {
        model: config.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: prompt },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    const script =
      response.data?.choices?.[0]?.message?.content ??
      "Sorry, I couldn't generate a script.";

    res.json({
      script,
      mode: config.mode,
      modelUsed: config.model,
    });
  } catch (err: any) {
    console.error("Error calling OpenRouter (generate):", err?.response?.data || err.message);
    res.status(500).json({ error: "Failed to generate script" });
  }
});

app.post("/api/edit", async (req, res) => {
  const {
    script,
    start,
    end,
    selectedText,
    instruction,
    userApiKey,
    userModel,
  } = req.body as {
    script?: string;
    start?: number;
    end?: number;
    selectedText?: string;
    instruction?: string;
    userApiKey?: string;
    userModel?: string;
  };

  if (!script || typeof script !== "string") {
    return res.status(400).json({ error: "script is required" });
  }

  if (typeof start !== "number" || typeof end !== "number") {
    return res.status(400).json({ error: "start and end must be numbers" });
  }

  if (start < 0 || end > script.length || start >= end) {
    return res.status(400).json({ error: "start and end must define a valid range" });
  }

  const selectedByIndex = script.slice(start, end);
  const selected = typeof selectedText === "string" ? selectedText : selectedByIndex;

  if (selectedText && selectedText !== selectedByIndex) {
    console.warn("Selected text mismatch between indices and provided text.");
  }

  const before = script.slice(0, start);
  const after = script.slice(end);

  let config: AiConfig;
  try {
    config = getAiConfig({ userApiKey, userModel });
  } catch (err: any) {
    console.error("AI config error:", err.message);
    return res.status(500).json({ error: "Server not configured for AI" });
  }

  const scriptWithMarkers = `${before}<<SELECTED>>${selected}<<END_SELECTED>>${after}`;

  const systemPrompt = [
    "You are helping a creator refine a script.",
    "You will receive the full script with the selected section wrapped in <<SELECTED>> and <<END_SELECTED>> markers.",
    "You will also receive the exact selected text and an editing instruction.",
    "Rewrite only the selected text based on the instruction.",
    "IMPORTANT:",
    "- Do not rewrite any other part of the script.",
    "- Do not include the markers in your output.",
    '- Respond ONLY with a JSON object like {\"replacement\": \"new text here\"} and nothing else.',
  ].join(" ");

  try {
    const response = await axios.post(
      `${config.baseUrl}/chat/completions`,
      {
        model: config.model,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              `Full script with markers:\n${scriptWithMarkers}`,
              "",
              `Selected text:\n${selected}`,
              "",
              `Editing instruction:\n${instruction || "Improve this text."}`,
            ].join("\n"),
          },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    const raw = response.data?.choices?.[0]?.message?.content ?? "";

    let replacement = selected;

    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.replacement === "string") {
        replacement = parsed.replacement;
      } else {
        replacement = raw.trim();
      }
    } catch {
      replacement = raw.trim();
    }

    return res.json({
      replacement,
      mode: config.mode,
      modelUsed: config.model,
    });
  } catch (err: any) {
    console.error("Error calling OpenRouter (edit):", err?.response?.data || err.message);
    return res.status(500).json({ error: "Failed to edit selection" });
  }
});

export { app };