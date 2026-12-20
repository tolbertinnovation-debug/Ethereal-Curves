/* Reads the website's own settings (assets/js/config.js) and catalog so the
   chatbots always quote the same numbers, fees and prices as the website. */

import JSON5 from "json5";
import { findLiteral, parseCatalog, CATALOG_PATH } from "./catalog.js";
import { headCommit, readFileAt } from "./github.js";
import { HttpError } from "./util.js";

const CACHE_MS = 60_000;
let cache = null; // { at, head, store, catalog } — per Worker instance

export function parseStore(src) {
  try {
    return JSON5.parse(findLiteral(src, "window.STORE", "{").text);
  } catch (e) {
    throw new HttpError(500, "Could not read the store settings (config.js): " + e.message);
  }
}

/* Latest settings + catalog. `fresh` skips the short cache (admin views). */
export async function loadStore(env, { fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache;
  const head = await headCommit(env);
  if (cache && cache.head === head) { cache.at = Date.now(); return cache; }
  const [cfg, cat] = await Promise.all([readFileAt(env, "assets/js/config.js", head), readFileAt(env, CATALOG_PATH, head)]);
  cache = { at: Date.now(), head, store: parseStore(cfg), catalog: parseCatalog(cat) };
  return cache;
}

export function forgetStoreCache() { cache = null; }

/* Plain-text facts for the chatbot prompt. */
export function storeFacts(S) {
  const phone = d => "+" + d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6, 9) + " " + d.slice(9);
  const pays = (S.payments || []).map(m => {
    if (m.number) return `- ${m.label}: send to ${m.number} (account name ${m.accountName || S.company}). ${m.steps || ""}`;
    if (m.accounts) return `- ${m.label} (${m.bank || "bank"}), account title ${m.accountName}: ` +
      m.accounts.map(a => `${a.currency} ${a.number}`).join(", ") + `. ${m.steps || ""}`;
    return `- ${m.label}: ${m.steps || ""}`;
  }).join("\n");
  const del = (S.delivery || []).map(d => `- ${d.label}: ${d.fee === null ? "quoted on WhatsApp" : d.fee === 0 ? "free" : "$" + d.fee}${d.note ? " (" + d.note + ")" : ""}`).join("\n");
  const promos = Object.entries(S.promoCodes || {}).map(([k, v]) => `${k} (${v.label})`).join(", ");
  return [
    `Business: ${S.brand} by ${S.company}, founded by ${S.founder}. "${S.tagline}". A luxury beauty and lifestyle brand for the full-figured woman, born in Liberia.`,
    `Store: ${S.storeAddress} (${S.location}). Open ${S.hours}.`,
    `Contact: WhatsApp ${phone(S.whatsapp)}${(S.phones || []).filter(p => p !== S.whatsapp).map(p => ", call " + phone(p)).join("")}, email ${S.email}.`,
    `Prices are in US dollars. Liberian dollar estimate: 1 USD ≈ ${S.currency && S.currency.lrdRate} LRD (confirmed on WhatsApp).`,
    `Delivery (free in Monrovia on orders over $${S.freeDeliveryOver}):\n${del}`,
    `Cash on delivery: a $${S.codDeposit} advance deposit is needed before a Monrovia delivery is dispatched; it counts toward the total. Pickup needs no deposit.`,
    `Payment methods:\n${pays}`,
    `Always use the order number as the payment reference.`,
    promos ? `Promo codes: ${promos}.` : "",
  ].filter(Boolean).join("\n");
}
