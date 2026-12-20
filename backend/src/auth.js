/* Admin sign-in: one password (ADMIN_PASSWORD secret) gives a signed token
   that lasts 12 hours. No database of users needed. */

import { HttpError, rateLimit, clientIp } from "./util.js";

const TOKEN_HOURS = 12;
const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function signingSecret(env) {
  // A separate secret is best; falling back to the password still works.
  return env.ADMIN_TOKEN_SECRET || ("ec-admin:" + env.ADMIN_PASSWORD);
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function login(env, request, password) {
  if (!env.ADMIN_PASSWORD) throw new HttpError(503, "The admin password has not been set yet (ADMIN_PASSWORD).");
  await rateLimit(env, "login", clientIp(request), 8, 15 * 60, "Too many sign-in attempts. Wait 15 minutes and try again.");
  // Compare digests so timing doesn't reveal the password length
  const [a, b] = await Promise.all([hmac("cmp", String(password || "")), hmac("cmp", env.ADMIN_PASSWORD)]);
  if (!sameString(a, b)) throw new HttpError(401, "Wrong password");
  const exp = Date.now() + TOKEN_HOURS * 3600_000;
  const payload = `admin.${exp}`;
  return { token: `${payload}.${await hmac(signingSecret(env), payload)}`, expires: exp };
}

export async function requireAdmin(env, request) {
  const h = request.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [who, exp, sig] = token.split(".");
  if (who !== "admin" || !exp || !sig || !env.ADMIN_PASSWORD) throw new HttpError(401, "Please sign in again");
  if (Number(exp) < Date.now()) throw new HttpError(401, "Your session ended. Please sign in again");
  const good = await hmac(signingSecret(env), `${who}.${exp}`);
  if (!sameString(good, sig)) throw new HttpError(401, "Please sign in again");
}
