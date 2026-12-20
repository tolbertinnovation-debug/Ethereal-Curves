/* Catalog: reads and writes assets/js/products.js.
   The file holds two JSON literals, window.CATEGORIES and window.PRODUCTS,
   so it stays a plain <script> for the website and plain data for this server. */

import { HttpError } from "./util.js";

export const CATALOG_PATH = "assets/js/products.js";

const HEADER = `/* =====================================================================
   ETHEREAL CURVES — PRODUCT CATALOG
   ---------------------------------------------------------------------
   This file is written by the store admin (etherealcurves.com/admin).
   The easiest way to add, change or remove products is the admin page.

   If you edit it by hand, keep it valid JSON inside the two blocks
   (double quotes, no trailing commas), or the admin cannot read it.

   Product fields
     id          unique, lowercase-with-dashes (used in the page address)
     name, category, sub (optional collection inside the category)
     price       US dollars; compareAt is an optional old price ("was")
     images      file names in assets/img/ without ".webp"; each also has
                 a small "-sm" copy. Names ending in .jpg/.png are used as-is.
     short, description, details, howTo, benefits[], claims[]
     options     [{ name, type: "swatch"|"button", values: [{ label, hex?, image? }] }]
     badge, isNew, bestseller, featured (1 = first), soldOut, comingSoon,
     brand, sizeGuide ("bra" | "body"), videos[]
   ===================================================================== */
`;

/* Find the array literal that follows `marker` and return its bounds.
   Skips strings and comments so brackets inside text don't count. */
export function findLiteral(src, marker, open = "[") {
  const at = src.indexOf(marker);
  if (at < 0) throw new HttpError(500, `Catalog file is missing "${marker}"`);
  let i = src.indexOf(open, at + marker.length);
  if (i < 0) throw new HttpError(500, `Catalog file: no list after "${marker}"`);
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      for (i++; i < src.length && src[i] !== q; i++) if (src[i] === "\\") i++;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2);
      if (i < 0) break;
      i++;
    } else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return { start, end: i + 1, text: src.slice(start, i + 1) };
    }
  }
  throw new HttpError(500, `Catalog file: "${marker}" list never ends`);
}

export function parseCatalog(src) {
  try {
    const categories = JSON.parse(findLiteral(src, "window.CATEGORIES").text);
    const products = JSON.parse(findLiteral(src, "window.PRODUCTS").text);
    return { categories, products };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(500, "The product file is not in the format the admin can read. " + e.message);
  }
}

export function renderCatalog({ categories, products }) {
  return HEADER + "\nwindow.CATEGORIES = " + JSON.stringify(categories, null, 2) +
    ";\n\nwindow.PRODUCTS = " + JSON.stringify(products, null, 2) + ";\n";
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const TEXT_FIELDS = { name: 120, short: 300, description: 3000, details: 1500, howTo: 1500, badge: 30, brand: 60 };
const LIST_FIELDS = { benefits: 12, claims: 12 };
const FLAGS = ["isNew", "bestseller", "soldOut", "comingSoon"];
const ALLOWED = new Set(["id", "name", "category", "sub", "price", "compareAt", "images", "short", "description",
  "details", "howTo", "benefits", "claims", "options", "badge", "brand", "featured", "sizeGuide", "videos", ...FLAGS]);

export function slugify(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

const IMAGE_NAME = /^[a-z0-9][a-z0-9-]{0,80}(\.(jpg|jpeg|png|webp))?$/;
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;

function cleanText(v, max) {
  if (v == null) return undefined;
  const s = String(v).replace(/\r\n?/g, "\n").trim();
  if (!s) return undefined;
  return s.length > max ? s.slice(0, max) : s;
}

function cleanMoney(v, field, required) {
  if (v === "" || v == null) {
    if (required) throw new HttpError(400, `${field} is required`);
    return undefined;
  }
  const n = Math.round(Number(v) * 100) / 100;
  if (!isFinite(n) || n < 0 || n > 100000) throw new HttpError(400, `${field} must be a number of US dollars`);
  return n;
}

function cleanOptions(list, images) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const o of list.slice(0, 6)) {
    const name = cleanText(o && o.name, 40);
    if (!name) continue;
    const type = o.type === "swatch" ? "swatch" : "button";
    const values = [];
    for (const v of (Array.isArray(o.values) ? o.values : []).slice(0, 60)) {
      const label = cleanText(v && (v.label ?? v), 60);
      if (!label) continue;
      const val = { label };
      if (v.hex && HEX.test(v.hex)) val.hex = v.hex.toLowerCase();
      if (v.image && images.includes(v.image)) val.image = v.image;
      if (typeof v.depth === "number") val.depth = v.depth;
      values.push(val);
    }
    if (values.length) out.push({ name, type, values });
  }
  return out.length ? out : undefined;
}

/* Turn admin input into a clean product. `existing` is the stored product
   (for edits) so fields the form doesn't know about are kept. */
export function normalizeProduct(input, catalog, existing) {
  if (!input || typeof input !== "object") throw new HttpError(400, "Product details are missing");
  const p = existing ? JSON.parse(JSON.stringify(existing)) : {};
  for (const k of Object.keys(input)) if (!ALLOWED.has(k)) delete input[k];

  for (const [k, max] of Object.entries(TEXT_FIELDS)) {
    if (k in input) { const v = cleanText(input[k], max); if (v === undefined) delete p[k]; else p[k] = v; }
  }
  if (!p.name) throw new HttpError(400, "Product name is required");

  const catId = "category" in input ? input.category : p.category;
  const cat = catalog.categories.find(c => c.id === catId);
  if (!cat) throw new HttpError(400, `Unknown collection "${catId}". Use one of: ${catalog.categories.map(c => c.id).join(", ")}`);
  p.category = cat.id;
  if ("sub" in input) {
    if (!input.sub) delete p.sub;
    else if ((cat.subs || []).some(s => s.id === input.sub)) p.sub = input.sub;
    else throw new HttpError(400, `"${input.sub}" is not a collection inside ${cat.name}`);
  }
  if (p.sub && !(cat.subs || []).some(s => s.id === p.sub)) delete p.sub;

  if ("price" in input) p.price = cleanMoney(input.price, "Price", true);
  if (p.price === undefined) throw new HttpError(400, "Price is required");
  if ("compareAt" in input) {
    const c = cleanMoney(input.compareAt, "Old price", false);
    if (c && c > p.price) p.compareAt = c; else delete p.compareAt;
  }

  if ("images" in input) {
    const imgs = (Array.isArray(input.images) ? input.images : []).map(String).filter(n => IMAGE_NAME.test(n));
    p.images = [...new Set(imgs)].slice(0, 12);
  }
  if (!p.images || !p.images.length) throw new HttpError(400, "Add at least one photo");

  for (const [k, max] of Object.entries(LIST_FIELDS)) {
    if (k in input) {
      const list = (Array.isArray(input[k]) ? input[k] : String(input[k] || "").split("\n"))
        .map(s => cleanText(s, 120)).filter(Boolean).slice(0, max);
      if (list.length) p[k] = list; else delete p[k];
    }
  }
  if ("options" in input) {
    const o = cleanOptions(input.options, p.images);
    if (o) p.options = o; else delete p.options;
  }
  for (const f of FLAGS) if (f in input) { if (input[f] === true || input[f] === "true") p[f] = true; else delete p[f]; }
  if ("featured" in input) {
    const n = parseInt(input.featured, 10);
    if (n > 0 && n < 1000) p.featured = n; else delete p.featured;
  }
  if ("sizeGuide" in input) { if (input.sizeGuide === "bra" || input.sizeGuide === "body") p.sizeGuide = input.sizeGuide; else delete p.sizeGuide; }

  if (!existing) {
    let id = slugify(input.id || p.name) || "product";
    const taken = new Set(catalog.products.map(x => x.id));
    if (taken.has(id)) { let n = 2; while (taken.has(id + "-" + n)) n++; id = id + "-" + n; }
    p.id = id;
  }
  // Keep a stable key order so diffs stay readable (an edited product keeps its own order)
  const order = [...(existing ? Object.keys(existing) : []), "id", "name", "category", "sub", "brand", "price", "compareAt", "badge", "isNew", "bestseller",
    "featured", "soldOut", "comingSoon", "images", "short", "description", "benefits", "howTo", "details", "claims",
    "sizeGuide", "options", "videos"];
  const sorted = {};
  for (const k of order) if (p[k] !== undefined) sorted[k] = p[k];
  for (const k of Object.keys(p)) if (!(k in sorted)) sorted[k] = p[k];
  return sorted;
}

/* ------------------------------------------------------------------ */
/* Changes                                                             */
/* ------------------------------------------------------------------ */

/* Apply product changes to a catalog (in place). Returns plain-language lines. */
export function applyProductChanges(catalog, changes) {
  const done = [];
  for (const ch of changes) {
    if (ch.op === "add_product") {
      const p = normalizeProduct({ ...ch.product }, catalog, null);
      catalog.products.unshift(p);
      done.push(`Added "${p.name}" ($${p.price})`);
      ch.id = p.id;
    } else if (ch.op === "update_product") {
      const i = catalog.products.findIndex(x => x.id === ch.id);
      if (i < 0) throw new HttpError(404, `No product with id "${ch.id}"`);
      const p = normalizeProduct({ ...(ch.set || ch.product || {}) }, catalog, catalog.products[i]);
      p.id = catalog.products[i].id;
      catalog.products[i] = p;
      done.push(`Updated "${p.name}"`);
    } else if (ch.op === "remove_product") {
      const i = catalog.products.findIndex(x => x.id === ch.id);
      if (i < 0) throw new HttpError(404, `No product with id "${ch.id}"`);
      const [p] = catalog.products.splice(i, 1);
      done.push(`Removed "${p.name}"`);
    } else {
      throw new HttpError(400, `Unknown product change "${ch.op}"`);
    }
  }
  return done;
}

/* Small searchable summary used by the chatbots */
export function productLine(p, cats) {
  const cat = cats.find(c => c.id === p.category);
  const sub = cat && (cat.subs || []).find(s => s.id === p.sub);
  const opts = (p.options || []).map(o => `${o.name}: ${o.values.map(v => v.label).slice(0, 14).join(", ")}${o.values.length > 14 ? "…" : ""}`).join("; ");
  const flags = [p.soldOut && "SOLD OUT", p.comingSoon && "COMING SOON", p.compareAt && `was $${p.compareAt}`].filter(Boolean).join(", ");
  return `[${p.id}] ${p.name} — $${p.price}${flags ? " (" + flags + ")" : ""} · ${cat ? cat.name : p.category}${sub ? " / " + sub.name : ""}` +
    `${p.short ? " · " + p.short : ""}${opts ? " · " + opts : ""}`;
}

const STOP = new Set("a an and are can do does for have how i in is it me my of on or the to what which with you your we our this that any some".split(" "));

/* Rank products by how well they match a question. */
export function searchProducts(catalog, query, limit = 6) {
  const words = String(query || "").toLowerCase().match(/[a-z0-9$]+/g) || [];
  const terms = words.filter(w => w.length > 1 && !STOP.has(w));
  if (!terms.length) return [];
  const priceMax = (query.match(/(?:under|below|less than|max)\s*\$?(\d+)/i) || [])[1];
  const scored = catalog.products.map(p => {
    const cat = catalog.categories.find(c => c.id === p.category);
    const sub = cat && (cat.subs || []).find(s => s.id === p.sub);
    const hay = [p.name, p.brand, p.short, cat && cat.name, sub && sub.name, p.badge, (p.claims || []).join(" "),
      (p.options || []).map(o => o.values.map(v => v.label).join(" ")).join(" ")].join(" ").toLowerCase();
    let s = 0;
    for (const t of terms) {
      const stem = t.replace(/(es|s)$/, "");
      if (p.name.toLowerCase().includes(stem)) s += 3;
      else if (hay.includes(stem)) s += 1;
    }
    if (priceMax && p.price <= Number(priceMax)) s += 1;
    if (p.soldOut) s -= 0.5;
    return { p, s };
  }).filter(x => x.s > 0);
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map(x => x.p);
}
