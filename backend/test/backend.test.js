import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseCatalog, renderCatalog, normalizeProduct, applyProductChanges, searchProducts, slugify } from "../src/catalog.js";
import { parseStore, storeFacts } from "../src/storeinfo.js";
import { fitMessages, LIMITS } from "../src/ai.js";
import { parseCustomerReply, previewChanges } from "../src/chat.js";
import { login, requireAdmin } from "../src/auth.js";
import { createOrder, trackOrder, submitPayment, reviewPayment, listOrders, setOrderStatus } from "../src/orders.js";

const catalogSrc = fs.readFileSync(new URL("../../assets/js/products.js", import.meta.url), "utf8");
const configSrc = fs.readFileSync(new URL("../../assets/js/config.js", import.meta.url), "utf8");
const fresh = () => parseCatalog(catalogSrc);

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(k, type) { const v = this.m.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; }
  async put(k, v) { this.m.set(k, String(v)); }
}
const req = (headers = {}) => new Request("https://x/api", { headers: { "cf-connecting-ip": "1.2.3.4", ...headers } });

test("catalog file round-trips exactly", () => {
  const c = fresh();
  assert.equal(c.products.length, 60);
  assert.equal(renderCatalog(c), catalogSrc);
});

test("every existing product survives normalize unchanged", () => {
  const c = fresh();
  for (const p of c.products) {
    const n = normalizeProduct({}, c, p);
    assert.deepEqual(JSON.parse(JSON.stringify(n)), p, p.id);
  }
});

test("add, update and remove products", () => {
  const c = fresh();
  const changes = [{ op: "add_product", product: { name: "Velvet Rose Lipstick", category: "makeup", sub: "lipstick", price: "18.5", images: ["velvet-rose-ab12"], short: "Soft matte rose", options: [{ name: "Shade", type: "swatch", values: [{ label: "Rose", hex: "#B4466A" }] }], evil: "x" } }];
  const lines = applyProductChanges(c, changes);
  assert.match(lines[0], /Added "Velvet Rose Lipstick"/);
  const p = c.products[0];
  assert.equal(p.id, "velvet-rose-lipstick");
  assert.equal(p.price, 18.5);
  assert.equal(p.options[0].values[0].hex, "#b4466a");
  assert.equal(p.evil, undefined);
  applyProductChanges(c, [{ op: "update_product", id: p.id, set: { price: 20, soldOut: true, compareAt: 25 } }]);
  assert.equal(c.products[0].price, 20);
  assert.equal(c.products[0].soldOut, true);
  assert.equal(c.products[0].compareAt, 25);
  applyProductChanges(c, [{ op: "update_product", id: p.id, set: { soldOut: false } }]);
  assert.equal(c.products[0].soldOut, undefined);
  applyProductChanges(c, [{ op: "remove_product", id: p.id }]);
  assert.equal(c.products.length, 60);
  // a second product with the same name gets a unique id
  const twin = { name: "Velvet Rose Lipstick", category: "makeup", price: 5, images: ["a-b-c"] };
  applyProductChanges(c, [{ op: "add_product", product: { ...twin } }, { op: "add_product", product: { ...twin } }]);
  assert.equal(c.products[0].id, "velvet-rose-lipstick-2");
});

test("bad product input is refused with a clear message", () => {
  const c = fresh();
  assert.throws(() => normalizeProduct({ name: "X", category: "nope", price: 1, images: ["a-b"] }, c), /Unknown collection/);
  assert.throws(() => normalizeProduct({ name: "X", category: "makeup", images: ["a-b"] }, c), /Price is required/);
  assert.throws(() => normalizeProduct({ name: "X", category: "makeup", price: 3 }, c), /at least one photo/);
  assert.throws(() => normalizeProduct({ name: "X", category: "makeup", price: -3, images: ["a-b"] }, c), /number of US dollars/);
  assert.equal(slugify("Lace & Mesh Set — Plus"), "lace-and-mesh-set-plus");
});

test("product search finds what customers ask for", () => {
  const c = fresh();
  const gloss = searchProducts(c, "do you have lip gloss?");
  assert.ok(gloss.length && /gloss/i.test(gloss[0].name), gloss.map(p => p.name).join());
  const bra = searchProducts(c, "plus size bras under $30");
  assert.ok(bra.some(p => p.category === "intimates"));
  assert.deepEqual(searchProducts(c, "hello"), []);
});

test("store settings are read from config.js", () => {
  const S = parseStore(configSrc);
  assert.equal(S.whatsapp, "231888536203");
  const facts = storeFacts(S);
  assert.match(facts, /0555098503/);
  assert.match(facts, /6103458551/);
  assert.match(facts, /\+231 888 536 203/);
});

test("messages are trimmed to Grandpa AI limits", () => {
  const history = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(3000) }));
  history.push({ role: "user", content: "last question" });
  const out = fitMessages(["s".repeat(9000), "p".repeat(5000)], history);
  assert.ok(out.length <= LIMITS.messages);
  const total = out.reduce((n, m) => n + m.content.length, 0);
  assert.ok(total <= LIMITS.total, String(total));
  assert.ok(out.every(m => m.content.length <= LIMITS.perMessage));
  assert.equal(out[out.length - 1].content, "last question");
  assert.equal(out.filter(m => m.role !== "system")[0].role, "user");
});

test("customer replies: tags become cards and buttons, unknown ones are dropped", () => {
  const c = fresh();
  const id = c.products[0].id;
  const r = parseCustomerReply(`Try this one! [[product:${id}]] [[product:not-real]] When you've paid, tap below. [[action:confirm]] [[action:hack]]`, c);
  assert.deepEqual(r.products, [id]);
  assert.deepEqual(r.actions, ["confirm"]);
  assert.doesNotMatch(r.reply, /\[\[/);
});

test("assistant change previews are checked against real data", () => {
  const c = fresh();
  const id = c.products[3].id;
  const out = previewChanges([
    { op: "update_product", id, set: { price: 99 } },
    { op: "remove_product", id: "does-not-exist" },
    { op: "set_order_status", order: "ec-abc123", status: "paid" },
    { op: "drop_database" },
  ], c);
  assert.equal(out[0].after.price, 99);
  assert.equal(out[0].before.price, c.products[3].price);
  assert.match(out[1].error, /No product/);
  assert.equal(out[2].order, "EC-ABC123");
  assert.match(out[3].error, /Unknown change/);
});

test("admin sign-in tokens", async () => {
  const env = { ADMIN_PASSWORD: "correct horse", STORE_KV: new FakeKV() };
  await assert.rejects(login(env, req(), "nope"), /Wrong password/);
  const { token } = await login(env, req(), "correct horse");
  await requireAdmin(env, req({ authorization: "Bearer " + token }));
  await assert.rejects(requireAdmin(env, req({ authorization: "Bearer " + token.slice(0, -2) + "xx" })), /sign in/);
  await assert.rejects(requireAdmin({ ...env, ADMIN_PASSWORD: "changed" }, req({ authorization: "Bearer " + token })), /sign in/);
  for (let i = 0; i < 8; i++) await login(env, req(), "nope").catch(() => {});
  await assert.rejects(login(env, req(), "correct horse"), /Too many/);
});

test("order → payment report → admin confirms", async () => {
  const env = { STORE_KV: new FakeKV() };
  const c = fresh();
  const p = c.products[0];
  const order = { id: "EC-TEST01", items: [{ id: p.id, qty: 2, price: p.price, opts: {} }], subtotal: p.price * 2, discount: 0,
    deliveryLabel: "Delivery within Monrovia", deliveryFee: 5, total: p.price * 2 + 5, payment: "mtn",
    customer: { name: "Ama Kollie", phone: "0886 123 456" }, address: "Sinkor, Monrovia" };
  assert.deepEqual(await createOrder(env, order, c), { id: "EC-TEST01", created: true });
  assert.equal((await createOrder(env, order, c)).existed, true);

  await assert.rejects(trackOrder(env, { id: "EC-TEST01", phone: "0770000000" }), /couldn't find/);
  const t = await trackOrder(env, { id: "test01", phone: "+231 886 123 456" });
  assert.equal(t.status, "awaiting_payment");
  assert.equal(t.items[0].qty, 2);

  const shot = "data:image/png;base64,iVBORw0KGgo=";
  const after = await submitPayment(env, { id: "EC-TEST01", phone: "886123456", reference: "MP2412.1234.A", amount: t.total, screenshot: shot });
  assert.equal(after.status, "payment_review");
  assert.equal((await listOrders(env, "review")).length, 1);

  const reviewed = await reviewPayment(env, "EC-TEST01", 0, "confirm");
  assert.equal(reviewed.status, "paid");
  assert.equal(reviewed.payments[0].status, "confirmed");
  assert.equal((await listOrders(env, "review")).length, 0);
  assert.equal((await setOrderStatus(env, "EC-TEST01", "dispatched", "Rider left at 2pm")).status, "dispatched");
  assert.equal((await trackOrder(env, { id: "EC-TEST01", phone: "0886123456" })).statusLabel, "On the way");
});

test("a rejected payment puts the order back to waiting", async () => {
  const env = { STORE_KV: new FakeKV() };
  const c = fresh();
  await createOrder(env, { id: "EC-TEST02", items: [{ id: c.products[1].id, qty: 1, price: 1 }], subtotal: 1, total: 1, payment: "mtn",
    customer: { name: "B", phone: "0555000111" } }, c);
  const o = await adminGetOrderSafe(env);
  assert.match(o.priceCheck, /Website prices add up/); // price tampering is flagged
  await submitPayment(env, { id: "EC-TEST02", phone: "0555000111", reference: "ABCD123", amount: 1 });
  const r = await reviewPayment(env, "EC-TEST02", 0, "reject", "No such transaction");
  assert.equal(r.status, "awaiting_payment");
  assert.equal((await trackOrder(env, { id: "EC-TEST02", phone: "0555000111" })).lastPayment.reason, "No such transaction");
});

async function adminGetOrderSafe(env) {
  const { adminGetOrder } = await import("../src/orders.js");
  return adminGetOrder(env, "EC-TEST02");
}

test("editing a product keeps its field order", async () => {
  const { parseCatalog, applyProductChanges } = await import("../src/catalog.js");
  const fs = await import("node:fs");
  const cat = parseCatalog(fs.readFileSync(new URL("../../assets/js/products.js", import.meta.url), "utf8"));
  const before = Object.keys(cat.products.find(p => p.id === "matte-liquid-foundation"));
  applyProductChanges(cat, [{ op: "update_product", id: "matte-liquid-foundation", set: { price: 32 } }]);
  const after = cat.products.find(p => p.id === "matte-liquid-foundation");
  assert.deepEqual(Object.keys(after), before);
  assert.equal(after.price, 32);
});
