/* Ethereal Curves — customer chat assistant.
   Answers questions (Grandpa AI through the store backend), shows payment
   details, takes payment confirmations and tracks orders. Turned on by
   STORE.apiBase in config.js; without it the WhatsApp button stays. */
(function () {
  "use strict";
  var S = window.STORE || {};
  var API = String(S.apiBase || "").replace(/\/+$/, "");
  if (!API) return;

  var PRODUCTS = window.PRODUCTS || [];
  var byId = {};
  PRODUCTS.forEach(function (p) { byId[p.id] = p; });

  function $(s, el) { return (el || document).querySelector(s); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { return "$" + Number(n || 0).toFixed(2).replace(/\.00$/, ""); }
  function get(k, d) { try { var v = localStorage.getItem("ec_" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function sget(k, d) { try { var v = sessionStorage.getItem("ec_chat_" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function sset(k, v) { try { sessionStorage.setItem("ec_chat_" + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function img(name) { var m = /^(.*)\.(jpe?g|png|webp)$/.exec(name || ""); return "assets/img/" + (m ? m[1] + "-sm." + m[2] : name + "-sm.webp"); }
  function wa(text) { return "https://wa.me/" + S.whatsapp + (text ? "?text=" + encodeURIComponent(text) : ""); }

  var ICON = {
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01" stroke-width="2.4"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-6 16-2.5-6.5z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none"><path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.1.1.3 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.1 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/></svg>'
  };

  var history = sget("history", []); // [{role, content, products?, actions?}]

  /* ---------------- UI ---------------- */
  document.body.classList.add("has-chat");
  var root = document.createElement("div");
  root.className = "ecchat";
  root.innerHTML =
    '<button class="ecchat__launch" type="button" aria-label="Chat with Ethereal Curves" aria-expanded="false">' + ICON.chat + '<span>Ask us</span></button>' +
    '<section class="ecchat__panel" role="dialog" aria-label="Chat with Ethereal Curves" hidden>' +
      '<header class="ecchat__head"><img src="assets/img/logo-figure-sm.png" alt="" width="34" height="34"><div><b>Ethereal Curves</b><span>Shop assistant · replies in seconds</span></div>' +
      '<button type="button" class="ecchat__x" aria-label="Close chat">' + ICON.close + "</button></header>" +
      '<div class="ecchat__log" aria-live="polite"></div>' +
      '<div class="ecchat__chips">' +
        '<button type="button" data-chip="pay">Pay for my order</button>' +
        '<button type="button" data-chip="confirm">I\'ve paid — confirm it</button>' +
        '<button type="button" data-chip="track">Track my order</button>' +
        '<button type="button" data-chip="ask" data-q="What do you recommend for me?">Help me choose</button>' +
        '<button type="button" data-chip="ask" data-q="How much is delivery and how long does it take?">Delivery</button>' +
        '<a href="' + wa("Hello Ethereal Curves!") + '" target="_blank" rel="noopener">' + ICON.wa + " WhatsApp a person</a>" +
      "</div>" +
      '<form class="ecchat__form"><label class="sr-only" for="ecchatIn">Your message</label><textarea id="ecchatIn" rows="1" maxlength="1000" placeholder="Ask about products, delivery, payment…"></textarea>' +
      '<button type="submit" aria-label="Send">' + ICON.send + "</button></form>" +
      '<p class="ecchat__note">Answers come from our AI assistant (Grandpa AI) and may contain mistakes. Never share your MoMo PIN.</p>' +
    "</section>";
  document.body.appendChild(root);

  var panel = $(".ecchat__panel", root), log = $(".ecchat__log", root), input = $("#ecchatIn"), launch = $(".ecchat__launch", root);

  function open() {
    panel.hidden = false; launch.setAttribute("aria-expanded", "true"); root.classList.add("is-open");
    if (!log.children.length) restore();
    setTimeout(function () { input.focus({ preventScroll: true }); }, 60);
  }
  function close() { panel.hidden = true; launch.setAttribute("aria-expanded", "false"); root.classList.remove("is-open"); launch.focus(); }
  launch.addEventListener("click", function () { if (panel.hidden) open(); else close(); });
  $(".ecchat__x", root).addEventListener("click", close);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) close(); });

  function scroll() { log.scrollTop = log.scrollHeight; }
  function textHTML(t) {
    return esc(t).replace(/\\([*_#\-.])/g, "$1").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/^[ \t]*[-*•][ \t]+/gm, "• ").replace(/^#{1,4}[ \t]+/gm, "").replace(/\n/g, "<br>");
  }
  function bubble(role, html) {
    var d = document.createElement("div");
    d.className = "ecchat__msg ecchat__msg--" + role;
    d.innerHTML = html;
    log.appendChild(d); scroll();
    return d;
  }
  function productCards(ids) {
    var list = (ids || []).map(function (id) { return byId[id]; }).filter(Boolean);
    if (!list.length) return "";
    return '<div class="ecchat__cards">' + list.map(function (p) {
      return '<a class="ecchat__card" href="#/product/' + esc(p.id) + '"><img src="' + esc(img(p.images[0])) + '" alt="" loading="lazy">' +
        "<span><b>" + esc(p.name) + "</b>" + money(p.price) + (p.soldOut ? " · Sold out" : "") + "</span></a>";
    }).join("") + "</div>";
  }
  var ACTION_LABEL = { pay: "Show payment details", confirm: "I've paid — confirm it", track: "Track my order", whatsapp: "WhatsApp a person" };
  function actionButtons(actions) {
    if (!actions || !actions.length) return "";
    return '<div class="ecchat__acts">' + actions.map(function (a) {
      return a === "whatsapp" ? '<a href="' + wa("Hello Ethereal Curves! I have a question.") + '" target="_blank" rel="noopener">' + ICON.wa + " " + ACTION_LABEL[a] + "</a>"
        : '<button type="button" data-act="' + a + '">' + ACTION_LABEL[a] + "</button>";
    }).join("") + "</div>";
  }
  function renderBot(m) { bubble("bot", textHTML(m.content) + productCards(m.products) + actionButtons(m.actions)); }

  function restore() {
    if (!history.length) {
      renderBot({ content: "Hello, beautiful! 💛 I'm the Ethereal Curves assistant. Ask me about our makeup, skincare, bras and shapewear, delivery, or paying for your order.", actions: [] });
      return;
    }
    history.forEach(function (m) { if (m.role === "user") bubble("me", textHTML(m.content)); else renderBot(m); });
  }

  /* ---------------- Talking to the assistant ---------------- */
  function post(path, body) {
    return fetch(API + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .catch(function () { throw new Error("We couldn't connect. Check your internet, or message us on WhatsApp."); })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) { var e = new Error((d.error && d.error.message) || "Something went wrong. Please try again."); e.code = d.error && d.error.code; throw e; }
          return d;
        });
      });
  }

  var busy = false;
  function ask(text) {
    text = String(text || "").trim();
    if (!text || busy) return;
    busy = true;
    bubble("me", textHTML(text));
    history.push({ role: "user", content: text });
    var typing = bubble("bot ecchat__typing", "<i></i><i></i><i></i>");
    var m = /#\/product\/([^/?]+)/.exec(location.hash);
    post("/api/chat", {
      messages: history.slice(-14).map(function (x) { return { role: x.role, content: x.content }; }),
      productId: m ? decodeURIComponent(m[1]) : undefined
    }).then(function (r) {
      typing.remove();
      var msg = { role: "assistant", content: r.reply, products: r.products, actions: r.actions };
      history.push(msg); renderBot(msg);
    }).catch(function (e) {
      typing.remove(); history.pop();
      var offline = e.code === "ai_not_configured";
      bubble("bot", textHTML(offline ? "Our assistant is not available right now, but I can still help you pay, confirm a payment or track an order. For anything else, our team is on WhatsApp." : e.message) +
        actionButtons(["whatsapp"]));
    }).then(function () { busy = false; sset("history", history.slice(-30)); });
  }

  $(".ecchat__form", root).addEventListener("submit", function (e) {
    e.preventDefault(); var t = input.value; input.value = ""; input.style.height = ""; ask(t);
  });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $(".ecchat__form", root).requestSubmit(); } });
  input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(110, input.scrollHeight) + "px"; });

  /* ---------------- Order helpers ---------------- */
  function myOrders() {
    var o = get("orders", {});
    return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
  }
  function orderField(prefill) {
    var mine = myOrders();
    var v = prefill || (mine[0] && mine[0].id) || "";
    return '<label>Order number<input name="id" required placeholder="EC-XXXXXX" value="' + esc(v) + '" autocapitalize="characters" list="ecchatOrders"></label>' +
      (mine.length ? '<datalist id="ecchatOrders">' + mine.slice(0, 8).map(function (o) { return '<option value="' + esc(o.id) + '">' + money(o.total) + "</option>"; }).join("") + "</datalist>" : "");
  }
  function phoneField() {
    var c = get("customer", {});
    return '<label>Phone number used for the order<input name="phone" type="tel" inputmode="tel" required placeholder="0886 000 000" value="' + esc(c.phone || "") + '"></label>';
  }

  function payDetails(orderId) {
    var o = orderId ? get("orders", {})[orderId] : myOrders()[0];
    var html = (o ? "<p>Your latest order <b>" + esc(o.id) + "</b> is <b>" + money(o.total) + "</b>" + (o.depositDue ? " (deposit due now: <b>" + money(o.depositDue) + "</b>)" : "") + ".</p>" : "<p>Place your order first, then pay using your order number as the reference.</p>") +
      (S.payments || []).filter(function (m) { return m.number || m.accounts; }).map(function (m) {
        return '<div class="ecchat__pay"><b>' + esc(m.label) + "</b>" +
          (m.number ? '<span>Number: <b>' + esc(m.number) + '</b> <button type="button" class="ecchat__copy" data-copy="' + esc(m.number) + '">Copy</button></span><span>Name: ' + esc(m.accountName || S.company) + "</span>" : "") +
          (m.accounts ? "<span>Account title: " + esc(m.accountName) + "</span>" + m.accounts.map(function (a) { return "<span>" + a.currency + ": <b>" + esc(a.number) + '</b> <button type="button" class="ecchat__copy" data-copy="' + esc(a.number) + '">Copy</button></span>'; }).join("") : "") +
          "</div>";
      }).join("") +
      "<p>Use <b>" + esc(o ? o.id : "your order number") + "</b> as the reference. When you've sent it, tap below so we can confirm.</p>";
    bubble("bot", html + actionButtons(["confirm"]));
  }

  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) return reject(new Error("Please choose a photo (screenshot)."));
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement("canvas");
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.78));
      };
      im.onerror = function () { reject(new Error("We couldn't read that photo. Try another.")); };
      im.src = url;
    });
  }

  function confirmForm(orderId) {
    var o = orderId ? get("orders", {})[orderId] : myOrders()[0];
    var methods = (S.payments || []).filter(function (m) { return m.id !== "cod"; });
    var d = bubble("bot ecchat__formcard",
      "<p><b>Confirm your payment</b><br>Fill this in after you send the money. We check every payment and confirm it here and on WhatsApp.</p>" +
      '<form class="ecchat__f">' + orderField(orderId) + phoneField() +
      '<label>Paid with<select name="method">' + methods.map(function (m) { return '<option value="' + m.id + '"' + (o && o.payment === m.id ? " selected" : "") + ">" + esc(m.label) + "</option>"; }).join("") + "</select></label>" +
      '<label>Transaction ID <small>(from your MoMo or bank message)</small><input name="reference" required minlength="4" maxlength="60" autocapitalize="characters"></label>' +
      '<div class="ecchat__row"><label>Amount sent<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" required value="' + (o ? (o.depositDue || o.total) : "") + '"></label>' +
      '<label>Currency<select name="currency"><option>USD</option><option>LRD</option></select></label></div>' +
      '<label>Name on the payment <small>(optional)</small><input name="payer" maxlength="100"></label>' +
      '<label>Screenshot <small>(optional, helps us confirm faster)</small><input name="shot" type="file" accept="image/*"></label>' +
      '<button type="submit" class="ecchat__btn">Send for confirmation</button><p class="ecchat__err" role="alert"></p></form>');
    var f = $("form", d);
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("button", f), err = $(".ecchat__err", f), file = f.elements.shot.files[0];
      btn.disabled = true; err.textContent = "";
      (file ? shrinkPhoto(file) : Promise.resolve(null)).then(function (shot) {
        return post("/api/payments", {
          id: f.elements.id.value, phone: f.elements.phone.value, method: f.elements.method.value, reference: f.elements.reference.value,
          amount: f.elements.amount.value, currency: f.elements.currency.value, payer: f.elements.payer.value, screenshot: shot
        });
      }).then(function (r) {
        d.innerHTML = "<p>✅ <b>Thank you!</b> We received your payment details for order <b>" + esc(r.id) + "</b>.</p><p>Status: <b>" + esc(r.statusLabel) +
          "</b>. We'll confirm as soon as we see the money (usually within a few hours during opening times, " + esc(S.hours || "") + ").</p>" +
          '<div class="ecchat__acts"><a href="' + wa("Hello! I paid for order " + r.id + ". Transaction ID: " + f.elements.reference.value + ".") + '" target="_blank" rel="noopener">' + ICON.wa + " Also tell us on WhatsApp</a>" +
          '<button type="button" data-act="track" data-order="' + esc(r.id) + '">Check status later</button></div>';
        history.push({ role: "assistant", content: "Payment details received for order " + r.id + " (" + r.statusLabel + ")." });
        sset("history", history.slice(-30)); scroll();
      }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; });
    });
  }

  var STEPS = ["awaiting_payment", "payment_review", "paid", "dispatched", "delivered"];
  function trackForm(orderId) {
    var d = bubble("bot ecchat__formcard", "<p><b>Track your order</b></p>" +
      '<form class="ecchat__f">' + orderField(orderId) + phoneField() + '<button type="submit" class="ecchat__btn">Check status</button><p class="ecchat__err" role="alert"></p></form>');
    var f = $("form", d);
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("button", f), err = $(".ecchat__err", f);
      btn.disabled = true; err.textContent = "";
      post("/api/orders/track", { id: f.elements.id.value, phone: f.elements.phone.value }).then(function (r) {
        var at = STEPS.indexOf(r.status === "ready" ? "dispatched" : r.status);
        var lp = r.lastPayment;
        d.innerHTML = "<p>Order <b>" + esc(r.id) + "</b> · " + money(r.total) + "</p>" +
          (r.status === "cancelled" ? "<p><b>This order was cancelled.</b></p>" :
          '<ol class="ecchat__steps">' + ["Waiting for payment", "Checking payment", "Paid", r.status === "ready" ? "Ready for pickup" : "On the way", "Delivered"].map(function (s, i) {
            return '<li class="' + (i < at ? "done" : i === at ? "now" : "") + '">' + s + "</li>";
          }).join("") + "</ol>") +
          (lp && lp.status === "rejected" ? "<p>⚠️ We couldn't confirm payment <b>" + esc(lp.reference) + "</b>: " + esc(lp.reason || "") + ". Please check the transaction ID or message us.</p>" : "") +
          "<p><small>" + r.items.map(function (i) { return i.qty + " × " + esc(i.name); }).join(", ") + "</small></p>" +
          actionButtons(r.status === "awaiting_payment" ? ["pay", "confirm"] : ["whatsapp"]);
        scroll();
      }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; });
    });
  }

  function runAction(a, orderId) {
    if (a === "pay") payDetails(orderId);
    else if (a === "confirm") confirmForm(orderId);
    else if (a === "track") trackForm(orderId);
  }

  root.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.copy) {
      var t = b.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { b.textContent = "Copied"; }, function () { b.textContent = t; });
      return;
    }
    if (b.dataset.act) runAction(b.dataset.act, b.dataset.order);
    if (b.dataset.chip === "ask") ask(b.dataset.q);
    else if (b.dataset.chip) runAction(b.dataset.chip);
  });
  root.addEventListener("click", function (e) {
    var a = e.target.closest(".ecchat__card");
    if (a && window.matchMedia("(max-width: 600px)").matches) close();
  });

  // Buttons elsewhere on the site, e.g. the order confirmation page
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-chat-action]");
    if (!b || root.contains(b)) return;
    open(); runAction(b.dataset.chatAction, b.dataset.order);
  });
})();
