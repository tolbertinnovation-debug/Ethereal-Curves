/* Ethereal Curves store API — Cloudflare Worker.
   Public:  chat, place order, track order, report payment
   Admin:   products (saved to GitHub → live website), orders, payments, assistant */

import { HttpError, json, readJson, rateLimit, clientIp } from "./util.js";
import { login, requireAdmin } from "./auth.js";
import { CATALOG_PATH, parseCatalog, renderCatalog, applyProductChanges } from "./catalog.js";
import { commitFiles } from "./github.js";
import { loadStore, forgetStoreCache } from "./storeinfo.js";
import { createOrder, trackOrder, submitPayment, listOrders, adminGetOrder, setOrderStatus, reviewPayment, getProof, normalizeOrderId } from "./orders.js";
import { customerChat, adminChat, previewChanges } from "./chat.js";
import { parseDataUrl } from "./util.js";

function corsHeaders(env, request) {
  const origin = request.headers.get("origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || (env.ALLOW_LOCALHOST === "true" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return ok ? {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    vary: "origin",
  } : { vary: "origin" };
}

/* ---------------- Saving products ---------------- */

const IMG_NAME = /^[a-z0-9][a-z0-9-]{2,80}$/;
const IMG_TYPES = { "image/webp": "webp", "image/jpeg": "jpg" };

function imageFiles(newImages) {
  const files = [];
  for (const im of (Array.isArray(newImages) ? newImages : []).slice(0, 12)) {
    const base = String(im.name || "").replace(/\.(webp|jpg)$/, "");
    if (!IMG_NAME.test(base)) throw new HttpError(400, `Bad photo name "${im.name}"`);
    const full = parseDataUrl(im.full, Object.keys(IMG_TYPES), 2_500_000);
    const small = parseDataUrl(im.small, Object.keys(IMG_TYPES), 1_000_000);
    const ext = IMG_TYPES[full.mime];
    if (IMG_TYPES[small.mime] !== ext) throw new HttpError(400, "Both photo sizes must be the same type");
    if (String(im.name).endsWith(".jpg") !== (ext === "jpg")) throw new HttpError(400, `Photo "${im.name}" has the wrong type`);
    files.push({ path: `assets/img/${base}.${ext}`, base64: full.data }, { path: `assets/img/${base}-sm.${ext}`, base64: small.data });
  }
  return files;
}

async function saveProductChanges(env, changes, newImages) {
  if (!changes.length) throw new HttpError(400, "Nothing to save");
  const imgs = imageFiles(newImages);
  let lines = [];
  const result = await commitFiles(env, async read => {
    const catalog = parseCatalog(await read(CATALOG_PATH));
    lines = applyProductChanges(catalog, changes.map(c => ({ ...c })));
    const html = await read("index.html");
    const bumped = html.replace(/assets\/js\/products\.js(\?v=[\w-]+)?"/, `assets/js/products.js?v=${Date.now().toString(36)}"`);
    const files = [...imgs, { path: CATALOG_PATH, text: renderCatalog(catalog) }];
    if (bumped !== html) files.push({ path: "index.html", text: bumped });
    return { message: "Store admin: " + lines.join("; ").slice(0, 300), files };
  });
  forgetStoreCache();
  return { ok: true, done: lines, commit: result.commit, note: "Saved. The website updates in 1 to 2 minutes (phones may need a refresh)." };
}

/* ---------------- Router ---------------- */

async function route(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  const ip = clientIp(request);

  if (path === "/" || path === "/api/health") {
    return json({ ok: true, service: "Ethereal Curves store API",
      features: { assistant: !!env.AI_API_KEY, products: !!env.STORE_GITHUB_TOKEN, admin: !!env.ADMIN_PASSWORD, orders: !!env.STORE_KV } });
  }

  /* ----- Public ----- */
  if (path === "/api/chat" && method === "POST") {
    await rateLimit(env, "chat", ip, 40, 600, "You're sending messages very fast. Please wait a few minutes, or message us on WhatsApp.");
    const day = new Date().toISOString().slice(0, 10);
    await rateLimit(env, "chatday", day, Number(env.CHAT_DAILY_LIMIT || 3000), 86400, "The assistant is resting for today. Please message us on WhatsApp.");
    const body = await readJson(request, 60_000);
    return json(await customerChat(env, body, await loadStore(env)));
  }
  if (path === "/api/orders" && method === "POST") {
    await rateLimit(env, "order", ip, 15, 3600);
    const body = await readJson(request, 100_000);
    const { catalog } = await loadStore(env);
    return json(await createOrder(env, body, catalog));
  }
  if (path === "/api/orders/track" && method === "POST") {
    await rateLimit(env, "track", ip, 30, 3600);
    return json(await trackOrder(env, await readJson(request, 10_000)));
  }
  if (path === "/api/payments" && method === "POST") {
    await rateLimit(env, "pay", ip, 10, 3600, "Too many payment reports. Please message us on WhatsApp.");
    return json(await submitPayment(env, await readJson(request, 2_200_000)));
  }

  /* ----- Admin ----- */
  if (path === "/api/admin/login" && method === "POST") {
    const body = await readJson(request, 10_000);
    return json(await login(env, request, body.password));
  }
  if (!path.startsWith("/api/admin/")) throw new HttpError(404, "Not found");
  await requireAdmin(env, request);

  if (path === "/api/admin/catalog" && method === "GET") {
    const s = await loadStore(env, { fresh: true });
    return json({ ...s.catalog, store: { payments: s.store.payments, brand: s.store.brand }, version: s.head });
  }
  if (path === "/api/admin/save" && method === "POST") {
    const body = await readJson(request);
    return json(await saveProductChanges(env, Array.isArray(body.changes) ? body.changes : [], body.newImages));
  }
  if (path === "/api/admin/apply" && method === "POST") {
    // Changes proposed by the assistant and approved by the owner
    const body = await readJson(request);
    const changes = Array.isArray(body.changes) ? body.changes.slice(0, 10) : [];
    const productChanges = changes.filter(c => ["add_product", "update_product", "remove_product"].includes(c.op));
    const orderChanges = changes.filter(c => c.op === "set_order_status");
    const done = [];
    for (const c of orderChanges) {
      const o = await setOrderStatus(env, c.order, c.status, c.note);
      done.push(`Order ${o.id} is now "${c.status}"`);
    }
    let saved = null;
    if (productChanges.length) {
      saved = await saveProductChanges(env, productChanges, body.newImages);
      done.push(...saved.done);
    }
    return json({ ok: true, done, note: saved ? saved.note : undefined });
  }
  if (path === "/api/admin/preview" && method === "POST") {
    const body = await readJson(request);
    return json({ changes: previewChanges(body.changes, (await loadStore(env, { fresh: true })).catalog) });
  }
  if (path === "/api/admin/orders" && method === "GET") {
    return json({ orders: await listOrders(env, url.searchParams.get("status") || "") });
  }
  let m = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
  if (m && method === "GET") return json(await adminGetOrder(env, decodeURIComponent(m[1])));
  m = path.match(/^\/api\/admin\/orders\/([^/]+)\/status$/);
  if (m && method === "POST") {
    const body = await readJson(request, 10_000);
    return json(await setOrderStatus(env, decodeURIComponent(m[1]), body.status, body.note));
  }
  m = path.match(/^\/api\/admin\/orders\/([^/]+)\/payments\/(\d+)$/);
  if (m && method === "POST") {
    const body = await readJson(request, 10_000);
    return json(await reviewPayment(env, decodeURIComponent(m[1]), Number(m[2]), body.decision, body.reason));
  }
  m = path.match(/^\/api\/admin\/orders\/([^/]+)\/payments\/(\d+)\/proof$/);
  if (m && method === "GET") return json({ image: await getProof(env, normalizeOrderId(decodeURIComponent(m[1])), m[2]) });
  if (path === "/api/admin/chat" && method === "POST") {
    const body = await readJson(request, 4_000_000);
    return json(await adminChat(env, body, await loadStore(env, { fresh: true })));
  }
  throw new HttpError(404, "Not found");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await route(request, env, url);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) console.error(e && e.stack || e);
      res = json({ error: { message: e instanceof HttpError ? e.message : "Something went wrong on our side. Please try again.", code: e.code } }, status);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};
