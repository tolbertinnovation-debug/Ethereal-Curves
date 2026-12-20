export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || undefined;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export async function readJson(request, maxBytes = 8_000_000) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > maxBytes) throw new HttpError(413, "That is too large to send. Use smaller photos.");
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, "That is too large to send. Use smaller photos.");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "The request was not valid JSON");
  }
}

export function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "local";
}

/* Fixed-window counter in KV. Good enough to stop floods; not exact. */
export async function rateLimit(env, name, key, limit, windowSec, message) {
  const k = `rl:${name}:${key}`;
  const n = Number((await env.STORE_KV.get(k)) || 0);
  if (n >= limit) throw new HttpError(429, message || "Too many requests. Please wait a little and try again.");
  await env.STORE_KV.put(k, String(n + 1), { expirationTtl: Math.max(60, windowSec) });
}

export function utf8ToBase64(str) {
  return bytesToBase64(new TextEncoder().encode(str));
}

export function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* Accepts "data:image/webp;base64,AAAA" and returns { mime, data } */
export function parseDataUrl(s, allowed, maxBytes) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ""));
  if (!m) throw new HttpError(400, "A photo could not be read. Please choose it again.");
  if (allowed && !allowed.includes(m[1])) throw new HttpError(400, `Photos must be ${allowed.join(" or ")}`);
  const size = Math.floor(m[2].length * 3 / 4);
  if (maxBytes && size > maxBytes) throw new HttpError(413, "A photo is too large. Please use a smaller one.");
  return { mime: m[1], data: m[2], size };
}

export function phoneDigits(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.startsWith("231")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return d;
}

export function money(n) {
  return "$" + Number(n || 0).toFixed(2).replace(/\.00$/, "");
}
