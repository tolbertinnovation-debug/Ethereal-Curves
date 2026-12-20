/* Grandpa AI (libgrandpaai.com) — OpenAI-style chat completions.
   Any OpenAI-compatible service works by changing AI_BASE_URL / AI_MODEL. */

import { HttpError } from "./util.js";

export const LIMITS = { messages: 40, perMessage: 8000, total: 24000, maxTokens: 1500 };

function textLen(content) {
  if (typeof content === "string") return content.length;
  return content.reduce((n, part) => n + (part.type === "text" ? part.text.length : 0), 0);
}

function clip(s, max) { return s.length > max ? s.slice(0, max - 1) + "…" : s; }

/* Build a request that fits the API limits: system messages first, then as
   much recent history as fits. The last message must be from the user. */
export function fitMessages(systemParts, history) {
  const sys = systemParts.filter(Boolean).map(t => ({ role: "system", content: clip(t, LIMITS.perMessage) }));
  let budget = LIMITS.total - sys.reduce((n, m) => n + m.content.length, 0) - 200;
  const room = LIMITS.messages - sys.length;
  const kept = [];
  for (let i = history.length - 1; i >= 0 && kept.length < room; i--) {
    const m = history[i];
    if (!m || !["user", "assistant"].includes(m.role)) continue;
    let content = m.content;
    if (typeof content === "string") content = clip(content, Math.min(LIMITS.perMessage, Math.max(0, budget)));
    const len = textLen(content);
    if (len > budget || (typeof content === "string" && !content.trim())) break;
    budget -= len;
    kept.unshift({ role: m.role, content });
  }
  while (kept.length && kept[0].role !== "user") kept.shift();
  if (!kept.length || kept[kept.length - 1].role !== "user") throw new HttpError(400, "Please type a message");
  return [...sys, ...kept];
}

export async function askAI(env, messages, { maxTokens = 700, temperature = 0.4, persona = "business" } = {}) {
  if (!env.AI_API_KEY) throw new HttpError(503, "The assistant is not switched on yet (AI_API_KEY is missing).", "ai_not_configured");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 55_000);
  let res;
  try {
    res = await fetch((env.AI_BASE_URL || "https://libgrandpaai.com/v1").replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: env.AI_MODEL || "grandpa-ai",
        messages,
        max_tokens: Math.min(maxTokens, LIMITS.maxTokens),
        temperature,
        grandpa: { persona, language: "english" },
      }),
    });
  } catch (e) {
    throw new HttpError(504, "The assistant took too long to answer. Please try again.", "ai_timeout");
  } finally {
    clearTimeout(timer);
  }
  let data = {};
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    const code = data.error && data.error.code;
    const msg = {
      401: "The assistant's API key was not accepted. Check AI_API_KEY.",
      403: "The assistant's API key is paused.",
      429: code === "credit_used_up" ? "The assistant has used up its AI credit. Top up the Grandpa AI key." : "The assistant is busy. Please try again in a minute.",
    }[res.status] || "The assistant could not answer right now. Please try again.";
    throw new HttpError(res.status === 400 ? 400 : 502, msg, code || "ai_error");
  }
  const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) throw new HttpError(502, "The assistant gave an empty answer. Please try again.", "ai_empty");
  return String(text).trim();
}
