// One-time: turn assets/js/products.js (which had small helper code) into
// pure data the admin can read and write. Usage: node scripts/convert-catalog.mjs
import fs from "node:fs";
import vm from "node:vm";
import { renderCatalog, parseCatalog } from "../src/catalog.js";
const file = new URL("../../assets/js/products.js", import.meta.url);
const src = fs.readFileSync(file, "utf8");
const ctx = { window: {} };
vm.runInNewContext(src, ctx);
const catalog = { categories: ctx.window.CATEGORIES, products: ctx.window.PRODUCTS };
const out = renderCatalog(JSON.parse(JSON.stringify(catalog)));
const back = parseCatalog(out);
if (JSON.stringify(back) !== JSON.stringify(catalog)) throw new Error("Round trip changed the data");
fs.writeFileSync(file, out);
console.log(`Converted ${catalog.products.length} products, ${catalog.categories.length} collections`);
