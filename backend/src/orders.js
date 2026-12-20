/* Orders and payment confirmations, kept in Cloudflare KV (private: customer
   names, phones and addresses never go into the public website repository). */

import { HttpError, phoneDigits, parseDataUrl, money } from "./util.js";

export const STATUSES = {
  awaiting_payment: "Waiting for payment",
  payment_review: "Payment received, being checked",
  paid: "Paid, being prepared",
  dispatched: "On the way",
  ready: "Ready for pickup",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const ORDER_ID = /^EC-[A-Z0-9]{4,12}$/;
const INDEX_KEY = "orders:index";
const INDEX_MAX = 1000;
const PROOF_TTL = 180 * 24 * 3600;

const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const num = v => { const n = Math.round(Number(v) * 100) / 100; return isFinite(n) ? n : 0; };

export function normalizeOrderId(v) {
  const id = String(v || "").trim().toUpperCase().replace(/\s+/g, "");
  const full = id.startsWith("EC-") ? id : "EC-" + id.replace(/^EC/, "");
  if (!ORDER_ID.test(full)) throw new HttpError(400, "That order number doesn't look right. It starts with EC-, like EC-AB12CD.");
  return full;
}

async function getOrder(env, id) {
  return env.STORE_KV.get("order:" + id, "json");
}

async function saveOrder(env, order) {
  await env.STORE_KV.put("order:" + order.id, JSON.stringify(order));
  const index = (await env.STORE_KV.get(INDEX_KEY, "json")) || [];
  const row = { id: order.id, date: order.date, name: order.customer.name, total: order.total, status: order.status, payment: order.payment,
    review: order.payments.some(p => p.status === "pending") };
  const i = index.findIndex(r => r.id === order.id);
  if (i >= 0) index[i] = row; else index.unshift(row);
  index.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  await env.STORE_KV.put(INDEX_KEY, JSON.stringify(index.slice(0, INDEX_MAX)));
}

function addHistory(order, status, note, by) {
  order.status = status;
  order.history.push({ at: new Date().toISOString(), status, note: note || undefined, by });
}

/* Called by the website when a customer places an order. */
export async function createOrder(env, body, catalog) {
  const id = normalizeOrderId(body.id);
  if (await getOrder(env, id)) return { id, existed: true };
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 50).map(it => {
    const p = catalog.products.find(x => x.id === it.id);
    const opts = {};
    for (const [k, v] of Object.entries(it.opts || {}).slice(0, 6)) opts[str(k, 40)] = str(v, 60);
    return { id: str(it.id, 80), name: p ? p.name : str(it.name, 120), opts, qty: Math.max(1, Math.min(99, parseInt(it.qty, 10) || 1)),
      price: num(it.price), catalogPrice: p ? p.price : null };
  });
  if (!items.length) throw new HttpError(400, "The order has no items");
  const serverSubtotal = num(items.reduce((s, it) => s + (it.catalogPrice ?? it.price) * it.qty, 0));
  const customer = body.customer || {};
  const order = {
    id,
    date: new Date().toISOString(),
    items,
    subtotal: num(body.subtotal),
    promo: body.promo ? str(body.promo, 30) : null,
    discount: num(body.discount),
    deliveryLabel: str(body.deliveryLabel, 80),
    deliveryFee: body.deliveryFee === null ? null : num(body.deliveryFee),
    total: num(body.total),
    payment: str(body.payment, 30),
    depositDue: num(body.depositDue) || null,
    customer: { name: str(customer.name, 100), phone: str(customer.phone, 30), email: str(customer.email, 120) },
    address: str(body.address, 300),
    notes: str(body.notes, 600),
    priceCheck: Math.abs(serverSubtotal - num(body.subtotal)) > 0.01 ? `Website prices add up to ${money(serverSubtotal)}, order says ${money(body.subtotal)}` : "ok",
    status: "awaiting_payment",
    payments: [],
    history: [],
  };
  if (!order.customer.name || phoneDigits(order.customer.phone).length < 7) throw new HttpError(400, "Name and phone number are required");
  addHistory(order, "awaiting_payment", "Order placed on the website", "customer");
  await saveOrder(env, order);
  return { id, created: true };
}

async function orderForCustomer(env, idIn, phone) {
  const id = normalizeOrderId(idIn);
  const order = await getOrder(env, id);
  const match = order && phoneDigits(order.customer.phone) === phoneDigits(phone) && phoneDigits(phone).length >= 7;
  if (!match) throw new HttpError(404, "We couldn't find that order with that phone number. Check both, or message us on WhatsApp.");
  return order;
}

export function publicView(order) {
  const last = [...order.payments].reverse()[0];
  return {
    id: order.id,
    date: order.date,
    status: order.status,
    statusLabel: STATUSES[order.status] || order.status,
    total: order.total,
    depositDue: order.depositDue,
    payment: order.payment,
    items: order.items.map(i => ({ name: i.name, qty: i.qty, opts: i.opts })),
    lastPayment: last ? { status: last.status, reference: last.reference, amount: last.amount, reason: last.reason } : null,
  };
}

export async function trackOrder(env, body) {
  return publicView(await orderForCustomer(env, body.id, body.phone));
}

/* A customer reports a payment (MoMo transaction ID / bank slip). */
export async function submitPayment(env, body) {
  const order = await orderForCustomer(env, body.id, body.phone);
  if (order.status === "cancelled") throw new HttpError(400, "This order was cancelled. Please message us on WhatsApp.");
  if (order.payments.filter(p => p.status === "pending").length >= 3) {
    throw new HttpError(429, "We already have payments waiting to be checked for this order. We'll confirm them soon.");
  }
  const reference = str(body.reference, 60);
  if (reference.length < 4) throw new HttpError(400, "Please enter the transaction ID from your payment message.");
  const amount = num(body.amount);
  if (amount <= 0) throw new HttpError(400, "Please enter the amount you sent.");
  const payment = {
    at: new Date().toISOString(),
    method: str(body.method, 30) || order.payment,
    reference,
    amount,
    currency: body.currency === "LRD" ? "LRD" : "USD",
    payer: str(body.payer, 100),
    note: str(body.note, 300),
    proof: false,
    status: "pending",
  };
  if (body.screenshot) {
    const shot = parseDataUrl(body.screenshot, ["image/jpeg", "image/png", "image/webp"], 1_500_000);
    await env.STORE_KV.put(`proof:${order.id}:${order.payments.length}`, `data:${shot.mime};base64,${shot.data}`, { expirationTtl: PROOF_TTL });
    payment.proof = true;
  }
  order.payments.push(payment);
  if (!["paid", "dispatched", "ready", "delivered"].includes(order.status)) {
    addHistory(order, "payment_review", `Customer reported ${payment.currency === "LRD" ? "L$" + amount : money(amount)} (${reference})`, "customer");
  } else {
    order.history.push({ at: payment.at, status: order.status, note: `Extra payment reported (${reference})`, by: "customer" });
  }
  await saveOrder(env, order);
  return publicView(order);
}

/* ---------------- Admin ---------------- */

export async function listOrders(env, status) {
  const index = (await env.STORE_KV.get(INDEX_KEY, "json")) || [];
  if (status === "review") return index.filter(r => r.review);
  return status ? index.filter(r => r.status === status) : index;
}

export async function adminGetOrder(env, id) {
  const order = await getOrder(env, normalizeOrderId(id));
  if (!order) throw new HttpError(404, "Order not found");
  return order;
}

export async function setOrderStatus(env, id, status, note) {
  if (!STATUSES[status]) throw new HttpError(400, `Unknown status "${status}". Use: ${Object.keys(STATUSES).join(", ")}`);
  const order = await adminGetOrder(env, id);
  if (status === "paid") for (const p of order.payments) if (p.status === "pending") p.status = "confirmed";
  addHistory(order, status, str(note, 300), "admin");
  await saveOrder(env, order);
  return order;
}

export async function reviewPayment(env, id, index, decision, reason) {
  const order = await adminGetOrder(env, id);
  const p = order.payments[index];
  if (!p) throw new HttpError(404, "Payment not found");
  if (decision === "confirm") {
    p.status = "confirmed";
    p.reviewedAt = new Date().toISOString();
    if (["awaiting_payment", "payment_review"].includes(order.status)) addHistory(order, "paid", `Payment ${p.reference} confirmed`, "admin");
    else order.history.push({ at: p.reviewedAt, status: order.status, note: `Payment ${p.reference} confirmed`, by: "admin" });
  } else if (decision === "reject") {
    p.status = "rejected";
    p.reason = str(reason, 200) || "We could not find this payment";
    p.reviewedAt = new Date().toISOString();
    const stillPending = order.payments.some(x => x.status === "pending");
    if (order.status === "payment_review" && !stillPending) addHistory(order, "awaiting_payment", `Payment ${p.reference} not found: ${p.reason}`, "admin");
    else order.history.push({ at: p.reviewedAt, status: order.status, note: `Payment ${p.reference} rejected: ${p.reason}`, by: "admin" });
  } else throw new HttpError(400, "Decision must be confirm or reject");
  await saveOrder(env, order);
  return order;
}

export async function getProof(env, id, index) {
  const data = await env.STORE_KV.get(`proof:${normalizeOrderId(id)}:${parseInt(index, 10)}`);
  if (!data) throw new HttpError(404, "No screenshot for this payment");
  return data;
}

export function orderLine(r) {
  return `${r.id} · ${r.date.slice(0, 10)} · ${r.name} · ${money(r.total)} · ${STATUSES[r.status] || r.status}${r.review ? " · PAYMENT TO CHECK" : ""}`;
}
