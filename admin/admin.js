/* Ethereal Curves — store admin.
   Talks to the store backend (window.STORE.apiBase). Product changes are
   saved to the website (live in 1–2 minutes); orders live in the backend. */
(function () {
  "use strict";

  var S = window.STORE || {};
  var API = String(S.apiBase || "").replace(/\/+$/, "");
  var TOKEN_KEY = "ec-admin-token";

  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { return "$" + Number(n || 0).toFixed(2).replace(/\.00$/, ""); }
  function slug(s) { return String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }
  function rand(n) { var s = ""; while (s.length < n) s += Math.random().toString(36).slice(2); return s.slice(0, n); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }

  var state = { token: null, catalog: null, staged: {}, chat: [], chatImgs: [], orderFilter: "review" };

  /* ---------------- API ---------------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { "content-type": "application/json" };
    if (state.token) headers.authorization = "Bearer " + state.token;
    return fetch(API + path, { method: opts.method || (opts.body ? "POST" : "GET"), headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .catch(function () { throw new Error("Can't reach the store backend. Check your internet connection."); })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.status === 401 && path !== "/api/admin/login") { signOut(); }
          if (!res.ok) { var e = new Error((data.error && data.error.message) || "Something went wrong (" + res.status + ")"); e.status = res.status; throw e; }
          return data;
        });
      });
  }

  var toastTimer;
  function toast(msg, isErr) {
    var t = $("#toast");
    t.textContent = msg; t.className = "toast" + (isErr ? " is-err" : ""); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, isErr ? 6000 : 3500);
  }

  function imgUrl(name, small) {
    if (state.staged[name]) return small ? state.staged[name].small : state.staged[name].full;
    var m = /^(.*)\.(jpe?g|png|webp)$/.exec(name);
    return "../assets/img/" + (m ? m[1] + (small ? "-sm" : "") + "." + m[2] : name + (small ? "-sm" : "") + ".webp");
  }

  /* ---------------- Photos ---------------- */
  var webpOk = (function () { try { var c = document.createElement("canvas"); c.width = c.height = 1; return c.toDataURL("image/webp").indexOf("data:image/webp") === 0; } catch (e) { return false; } })();

  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return createImageBitmap(file); }).catch(viaImg);
    }
    return viaImg();
    function viaImg() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), im = new Image();
        im.onload = function () { resolve(im); };
        im.onerror = function () { reject(new Error("That file isn't a photo we can read.")); };
        im.src = url;
      });
    }
  }
  function draw(bmp, max) {
    var w = bmp.width, h = bmp.height, k = Math.min(1, max / Math.max(w, h));
    var c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return webpOk ? c.toDataURL("image/webp", 0.84) : c.toDataURL("image/jpeg", 0.86);
  }
  /* Make the two sizes the website uses (1400px and 600px). */
  function processPhoto(file, base) {
    if (!/^image\//.test(file.type)) return Promise.reject(new Error(file.name + " is not a photo"));
    return loadBitmap(file).then(function (bmp) {
      var name = (slug(base) || "photo") + "-" + rand(4) + (webpOk ? "" : ".jpg");
      var p = { name: name, full: draw(bmp, 1400), small: draw(bmp, 600) };
      state.staged[name] = p;
      return p;
    });
  }

  /* ---------------- Sign in ---------------- */
  function showLogin(msg) {
    $("#app").hidden = true; $("#login").hidden = false;
    $("#loginErr").textContent = msg || "";
    $("#setupNote").hidden = !!API;
    setTimeout(function () { $("#pw").focus(); }, 50);
  }
  function signOut() { state.token = null; store(TOKEN_KEY, null); showLogin(); }

  $("#loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!API) { showLogin("The backend address (apiBase) is not set yet."); return; }
    var btn = $("button", this); btn.disabled = true;
    api("/api/admin/login", { body: { password: $("#pw").value } }).then(function (r) {
      state.token = r.token; store(TOKEN_KEY, r.token); $("#pw").value = ""; start();
    }).catch(function (err) { $("#loginErr").textContent = err.message; }).then(function () { btn.disabled = false; });
  });
  $("#signOut").addEventListener("click", signOut);

  function start() {
    $("#login").hidden = true; $("#app").hidden = false;
    loadCatalog(); refreshReviewCount();
    if (!state.chat.length) botSay("Hello! I can add products (send me a photo), change prices, mark items sold out and help with orders and payments. Nothing changes until you tap Apply.");
  }

  /* ---------------- Tabs ---------------- */
  $$(".tabs button").forEach(function (b) {
    b.addEventListener("click", function () { showTab(b.dataset.tab); });
  });
  function showTab(name) {
    $$(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === name)); });
    ["products", "orders", "assistant"].forEach(function (t) { $("#tab-" + t).hidden = t !== name; });
    if (name === "orders") loadOrders();
    if (name === "assistant") setTimeout(function () { $("#aInput").focus(); }, 50);
  }

  /* ---------------- Products ---------------- */
  function loadCatalog() {
    $("#pList").innerHTML = '<p class="empty">Loading products…</p>';
    return api("/api/admin/catalog").then(function (c) {
      state.catalog = c;
      var sel = $("#pCat"), keep = sel.value;
      sel.innerHTML = '<option value="">All collections</option>' + c.categories.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + "</option>"; }).join("");
      sel.value = keep;
      renderProducts();
    }).catch(function (e) { $("#pList").innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; });
  }
  function catName(id) { var c = state.catalog.categories.find(function (x) { return x.id === id; }); return c ? c.name : id; }

  function renderProducts() {
    var q = $("#pSearch").value.trim().toLowerCase(), cat = $("#pCat").value;
    var list = state.catalog.products.filter(function (p) {
      return (!cat || p.category === cat) && (!q || (p.name + " " + p.id + " " + (p.brand || "")).toLowerCase().indexOf(q) > -1);
    });
    $("#pCount").textContent = list.length + " of " + state.catalog.products.length + " products";
    $("#pList").innerHTML = list.length ? list.map(function (p) {
      return '<button class="prow" type="button" data-id="' + esc(p.id) + '">' +
        '<img src="' + esc(imgUrl(p.images[0], true)) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
        "<span><b>" + esc(p.name) + '</b><span class="meta">' + esc(catName(p.category)) + "</span><br>" +
        (p.soldOut ? '<span class="tag tag--out">Sold out</span>' : "") + (p.comingSoon ? '<span class="tag">Coming soon</span>' : "") +
        (p.badge ? '<span class="tag">' + esc(p.badge) + "</span>" : "") + "</span>" +
        '<span class="price">' + money(p.price) + "</span></button>";
    }).join("") : '<p class="empty">No products match.</p>';
  }
  $("#pSearch").addEventListener("input", renderProducts);
  $("#pCat").addEventListener("change", renderProducts);
  $("#pList").addEventListener("click", function (e) {
    var b = e.target.closest(".prow");
    if (b) openEditor(state.catalog.products.find(function (p) { return p.id === b.dataset.id; }));
  });
  $("#pAdd").addEventListener("click", function () { openEditor(null); });

  /* ---------------- Product editor ---------------- */
  var ed = { product: null, images: [], options: [] };
  var form = $("#edForm");

  function fillSubs(catId, sub) {
    var c = state.catalog.categories.find(function (x) { return x.id === catId; });
    var subs = (c && c.subs) || [];
    $("#edSub").innerHTML = '<option value="">—</option>' + subs.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + "</option>"; }).join("");
    $("#edSub").value = sub || "";
    $("#edSub").closest("label").hidden = !subs.length;
  }
  $("#edCat").addEventListener("change", function () { fillSubs(this.value, ""); });

  function openEditor(p) {
    ed.product = p;
    ed.images = p ? p.images.slice() : [];
    ed.options = p && p.options ? JSON.parse(JSON.stringify(p.options)) : [];
    $("#edTitle").textContent = p ? "Edit product" : "New product";
    $("#edCat").innerHTML = state.catalog.categories.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("");
    form.reset();
    var v = p || { category: $("#pCat").value || state.catalog.categories[0].id };
    ["name", "price", "compareAt", "brand", "short", "description", "howTo", "details", "featured", "sizeGuide"].forEach(function (k) {
      if (form.elements[k]) form.elements[k].value = v[k] == null ? "" : v[k];
    });
    var badge = form.elements.badge;
    if (v.badge && !Array.prototype.some.call(badge.options, function (o) { return o.value === v.badge; })) badge.add(new Option(v.badge, v.badge));
    badge.value = v.badge || "";
    form.elements.benefits.value = (v.benefits || []).join("\n");
    form.elements.claims.value = (v.claims || []).join("\n");
    ["isNew", "bestseller", "soldOut", "comingSoon"].forEach(function (k) { form.elements[k].checked = !!v[k]; });
    $("#edCat").value = v.category;
    fillSubs(v.category, v.sub);
    $("#edDanger").hidden = !p;
    $("#edErr").textContent = "";
    renderPhotos(); renderOptions();
    $("#editor").hidden = false; document.body.style.overflow = "hidden";
    $(".sheet__scroll", $("#editor")).scrollTop = 0;
  }
  function closeSheet(el) { el.hidden = true; document.body.style.overflow = ""; }
  $$("[data-close]").forEach(function (b) { b.addEventListener("click", function () { closeSheet(b.closest(".sheet")); }); });

  function renderPhotos() {
    $("#edPhotos").innerHTML = ed.images.map(function (n, i) {
      return '<div class="photo"><img src="' + esc(imgUrl(n, true)) + '" alt="">' + (state.staged[n] ? '<span class="tag new">New</span>' : "") +
        '<div class="acts">' + (i ? '<button type="button" data-first="' + i + '">Main</button>' : "<span></span>") +
        '<button type="button" data-rm="' + i + '">Remove</button></div></div>';
    }).join("") || '<p class="muted small">No photos yet.</p>';
  }
  $("#edPhotos").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.rm) ed.images.splice(Number(b.dataset.rm), 1);
    if (b.dataset.first) ed.images.unshift(ed.images.splice(Number(b.dataset.first), 1)[0]);
    renderPhotos(); renderOptions();
  });
  $("#edFile").addEventListener("change", function () {
    var files = Array.prototype.slice.call(this.files); this.value = "";
    var base = form.elements.name.value || "product";
    Promise.all(files.map(function (f) { return processPhoto(f, base); })).then(function (ps) {
      ps.forEach(function (p) { ed.images.push(p.name); });
      renderPhotos(); renderOptions();
    }).catch(function (e) { toast(e.message, true); });
  });

  function renderOptions() {
    $("#edOptions").innerHTML = ed.options.map(function (o, oi) {
      var swatch = o.type === "swatch";
      return '<div class="opt" data-oi="' + oi + '"><div class="opt__head"><label>' + (swatch ? "Shade / colour group name" : "Size group name") +
        '<input data-f="name" value="' + esc(o.name) + '" placeholder="' + (swatch ? "Shade" : "Size") + '"></label>' +
        '<button type="button" class="btn btn--danger btn--sm" data-rmopt="' + oi + '">Remove</button></div>' +
        o.values.map(function (v, vi) {
          return '<div class="optval' + (swatch ? "" : " no-color") + '" data-vi="' + vi + '"><input data-f="label" value="' + esc(v.label) + '" placeholder="' + (swatch ? "e.g. Ruby Red" : "e.g. XL") + '">' +
            (swatch ? '<input type="color" data-f="hex" value="' + esc(v.hex || "#c8a15a") + '" aria-label="Colour">' +
              '<select data-f="image" aria-label="Photo for this shade"><option value="">No photo</option>' + ed.images.map(function (n, i) { return '<option value="' + esc(n) + '"' + (v.image === n ? " selected" : "") + ">Photo " + (i + 1) + "</option>"; }).join("") + "</select>" : "") +
            '<button type="button" class="x" data-rmval="' + vi + '" aria-label="Remove">×</button></div>';
        }).join("") +
        '<button type="button" class="link" data-addval="' + oi + '">+ Add ' + (swatch ? "shade" : "size") + "</button></div>";
    }).join("");
  }
  function syncOptions() {
    $$("#edOptions .opt").forEach(function (el) {
      var o = ed.options[Number(el.dataset.oi)];
      o.name = $('[data-f="name"]', el).value;
      $$(".optval", el).forEach(function (row) {
        var v = o.values[Number(row.dataset.vi)];
        v.label = $('[data-f="label"]', row).value;
        var hex = $('[data-f="hex"]', row); if (hex) v.hex = hex.value;
        var im = $('[data-f="image"]', row); if (im) { if (im.value) v.image = im.value; else delete v.image; }
      });
    });
  }
  $("#edOptions").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    syncOptions();
    var opt = b.closest(".opt"), oi = opt ? Number(opt.dataset.oi) : -1;
    if (b.dataset.rmopt) ed.options.splice(Number(b.dataset.rmopt), 1);
    if (b.dataset.addval) ed.options[oi].values.push({ label: "" });
    if (b.dataset.rmval) ed.options[oi].values.splice(Number(b.dataset.rmval), 1);
    renderOptions();
  });
  $$("[data-addopt]").forEach(function (b) {
    b.addEventListener("click", function () {
      syncOptions();
      var sw = b.dataset.addopt === "swatch";
      ed.options.push({ name: sw ? "Shade" : "Size", type: sw ? "swatch" : "button", values: [{ label: "" }] });
      renderOptions();
    });
  });

  function lines(v) { return String(v || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean); }

  function collect() {
    syncOptions();
    var f = form.elements;
    return {
      name: f.name.value, category: f.category.value, sub: f.sub.value, price: f.price.value, compareAt: f.compareAt.value,
      badge: f.badge.value, brand: f.brand.value, short: f.short.value, description: f.description.value, howTo: f.howTo.value,
      details: f.details.value, benefits: lines(f.benefits.value), claims: lines(f.claims.value), images: ed.images.slice(),
      options: ed.options.map(function (o) { return { name: o.name, type: o.type, values: o.values.filter(function (v) { return v.label.trim(); }) }; }).filter(function (o) { return o.values.length; }),
      isNew: f.isNew.checked, bestseller: f.bestseller.checked, soldOut: f.soldOut.checked, comingSoon: f.comingSoon.checked,
      sizeGuide: f.sizeGuide.value, featured: f.featured.value,
    };
  }
  function stagedFor(names) {
    return names.filter(function (n) { return state.staged[n]; }).map(function (n) { var s = state.staged[n]; return { name: s.name, full: s.full, small: s.small }; });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var p = collect();
    var err = !p.name.trim() ? "Please enter a name." : !(Number(p.price) >= 0 && p.price !== "") ? "Please enter a price." : !p.images.length ? "Please add at least one photo." : "";
    if (err) { $("#edErr").textContent = err; return; }
    var change = ed.product ? { op: "update_product", id: ed.product.id, set: p } : { op: "add_product", product: p };
    save([change], stagedFor(p.images), $('button[type="submit"]', form)).then(function (ok) { if (ok) closeSheet($("#editor")); });
  });
  $("#edDelete").addEventListener("click", function () {
    if (!confirm('Remove "' + ed.product.name + '" from the website? Customers will no longer see it.')) return;
    save([{ op: "remove_product", id: ed.product.id }], [], this).then(function (ok) { if (ok) closeSheet($("#editor")); });
  });

  function save(changes, newImages, btn) {
    if (btn) btn.disabled = true;
    $("#edErr").textContent = "";
    return api("/api/admin/save", { body: { changes: changes, newImages: newImages } }).then(function (r) {
      toast(r.done.join(". ") + ". " + r.note);
      return loadCatalog().then(function () { return true; });
    }).catch(function (e) { $("#edErr").textContent = e.message; toast(e.message, true); return false; })
      .then(function (ok) { if (btn) btn.disabled = false; return ok; });
  }

  /* ---------------- Orders ---------------- */
  var STATUS = { awaiting_payment: "Waiting for payment", payment_review: "Payment to check", paid: "Paid", dispatched: "On the way", ready: "Ready for pickup", delivered: "Delivered", cancelled: "Cancelled" };
  var PAYNAME = { mtn: "MTN MoMo", ecobank: "Ecobank", cod: "Cash on delivery", orange: "Orange Money" };

  function refreshReviewCount() {
    api("/api/admin/orders?status=review").then(function (r) {
      var b = $("#reviewCount"); b.textContent = r.orders.length; b.hidden = !r.orders.length;
    }).catch(function () {});
  }
  setInterval(function () { if (state.token) refreshReviewCount(); }, 60000);

  $("#oFilters").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    $$("#oFilters button").forEach(function (x) { x.classList.toggle("is-on", x === b); });
    state.orderFilter = b.dataset.f; loadOrders();
  });
  function loadOrders() {
    $("#oList").innerHTML = '<p class="empty">Loading orders…</p>';
    api("/api/admin/orders?status=" + encodeURIComponent(state.orderFilter)).then(function (r) {
      $("#oList").innerHTML = r.orders.length ? r.orders.map(function (o) {
        return '<button class="orow" type="button" data-id="' + esc(o.id) + '"><span><b>' + esc(o.id) + "</b> · " + esc(o.name) +
          '<br><span class="muted small">' + new Date(o.date).toLocaleString() + " · " + esc(PAYNAME[o.payment] || o.payment) + "</span></span>" +
          '<span class="r"><b>' + money(o.total) + "</b><br>" + (o.review ? '<span class="tag tag--warn">Check payment</span>' : '<span class="tag' + (o.status === "paid" || o.status === "delivered" ? " tag--ok" : "") + '">' + esc(STATUS[o.status] || o.status) + "</span>") + "</span></button>";
      }).join("") : '<p class="empty">' + (state.orderFilter === "review" ? "No payments waiting to be checked. 🎉" : "No orders here yet.") + "</p>";
    }).catch(function (e) { $("#oList").innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; });
  }
  $("#oList").addEventListener("click", function (e) { var b = e.target.closest(".orow"); if (b) openOrder(b.dataset.id); });

  function waLink(phone, text) { var d = String(phone || "").replace(/\D/g, ""); if (d.indexOf("231") !== 0) d = "231" + d.replace(/^0/, ""); return "https://wa.me/" + d + "?text=" + encodeURIComponent(text); }

  function openOrder(id) {
    $("#odTitle").textContent = id;
    $("#odBody").innerHTML = '<p class="empty">Loading…</p>';
    $("#order").hidden = false; document.body.style.overflow = "hidden";
    api("/api/admin/orders/" + encodeURIComponent(id)).then(renderOrder).catch(function (e) { $("#odBody").innerHTML = '<p class="empty">' + esc(e.message) + "</p>"; });
  }
  function renderOrder(o) {
    var c = o.customer;
    var hello = "Hello " + c.name.split(" ")[0] + ", this is Ethereal Curves about your order " + o.id + ". ";
    $("#odBody").innerHTML =
      (o.priceCheck && o.priceCheck !== "ok" ? '<div class="warnbox">⚠️ ' + esc(o.priceCheck) + ". Check the total before confirming.</div>" : "") +
      '<div class="card"><h3>' + esc(STATUS[o.status] || o.status) + '</h3><dl class="kv"><dt>Total</dt><dd><b>' + money(o.total) + "</b>" + (o.depositDue ? " (deposit " + money(o.depositDue) + ")" : "") +
      "</dd><dt>Payment</dt><dd>" + esc(PAYNAME[o.payment] || o.payment) + "</dd><dt>Placed</dt><dd>" + new Date(o.date).toLocaleString() + "</dd></dl></div>" +
      '<div class="card"><h3>Customer</h3><dl class="kv"><dt>Name</dt><dd>' + esc(c.name) + "</dd><dt>Phone</dt><dd>" + esc(c.phone) +
      "</dd>" + (c.email ? "<dt>Email</dt><dd>" + esc(c.email) + "</dd>" : "") + "<dt>Deliver to</dt><dd>" + esc(o.address) + "</dd>" + (o.notes ? "<dt>Notes</dt><dd>" + esc(o.notes) + "</dd>" : "") + "</dl>" +
      '<div class="row"><a class="btn btn--ok btn--sm" target="_blank" rel="noopener" href="' + waLink(c.phone, hello) + '">WhatsApp customer</a><a class="btn btn--outline btn--sm" href="tel:' + esc(c.phone) + '">Call</a></div></div>' +
      '<div class="card"><h3>Items</h3><ul class="items">' + o.items.map(function (i) {
        var opts = Object.keys(i.opts || {}).map(function (k) { return k + ": " + i.opts[k]; }).join(", ");
        return "<li><span>" + i.qty + " × " + esc(i.name) + (opts ? '<br><span class="muted small">' + esc(opts) + "</span>" : "") + "</span><span>" + money(i.price * i.qty) + "</span></li>";
      }).join("") + "<li><span>Delivery · " + esc(o.deliveryLabel) + "</span><span>" + (o.deliveryFee === null ? "Quote" : money(o.deliveryFee)) + "</span></li>" +
      (o.discount ? "<li><span>Discount " + esc(o.promo || "") + "</span><span>−" + money(o.discount) + "</span></li>" : "") + "</ul></div>" +
      '<div class="card"><h3>Payments</h3>' + (o.payments.length ? o.payments.map(function (p, i) {
        return '<div class="pay' + (p.status === "pending" ? " pay--pending" : "") + '"><b>' + (p.currency === "LRD" ? "L$" + p.amount : money(p.amount)) + "</b> · " + esc(PAYNAME[p.method] || p.method) +
          ' · <span class="tag' + (p.status === "confirmed" ? " tag--ok" : p.status === "rejected" ? " tag--out" : " tag--warn") + '">' + esc(p.status === "pending" ? "To check" : p.status) + "</span>" +
          '<br>Transaction ID: <b>' + esc(p.reference) + "</b>" + (p.payer ? "<br>Sent by: " + esc(p.payer) : "") + (p.note ? "<br>Note: " + esc(p.note) : "") +
          '<br><span class="muted small">' + new Date(p.at).toLocaleString() + "</span>" + (p.reason ? '<br><span class="muted small">Reason: ' + esc(p.reason) + "</span>" : "") +
          '<div class="row">' + (p.proof ? '<button class="btn btn--outline btn--sm" type="button" data-proof="' + i + '">View screenshot</button>' : "") +
          (p.status === "pending" ? '<button class="btn btn--ok btn--sm" type="button" data-pay="' + i + '" data-d="confirm">Money received ✓</button><button class="btn btn--danger btn--sm" type="button" data-pay="' + i + '" data-d="reject">Not received</button>' : "") +
          '</div><div data-proofbox="' + i + '"></div></div>';
      }).join("") : '<p class="muted">No payment reported yet.</p>') +
      '<p class="muted small">Check your MoMo or bank messages for the transaction ID before confirming.</p></div>' +
      '<div class="card"><h3>Update status</h3><label>Status<select id="odStatus">' + Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (k === o.status ? " selected" : "") + ">" + STATUS[k] + "</option>"; }).join("") +
      '</select></label><label>Note <span class="muted small">(optional, the customer sees the status)</span><input id="odNote" maxlength="300"></label><button class="btn btn--dark btn--block" type="button" id="odSave">Update status</button></div>' +
      '<div class="card"><h3>History</h3><ul class="history">' + o.history.slice().reverse().map(function (h) {
        return "<li><b>" + esc(STATUS[h.status] || h.status) + "</b>" + (h.note ? " — " + esc(h.note) : "") + '<br><span class="muted small">' + new Date(h.at).toLocaleString() + " · " + esc(h.by) + "</span></li>";
      }).join("") + "</ul></div>";

    $("#odSave").onclick = function () {
      var b = this; b.disabled = true;
      api("/api/admin/orders/" + encodeURIComponent(o.id) + "/status", { body: { status: $("#odStatus").value, note: $("#odNote").value } })
        .then(function (n) { toast("Order updated"); renderOrder(n); loadOrders(); refreshReviewCount(); })
        .catch(function (e) { toast(e.message, true); b.disabled = false; });
    };
    $$("[data-pay]", $("#odBody")).forEach(function (b) {
      b.onclick = function () {
        var d = b.dataset.d, reason = "";
        if (d === "reject") { reason = prompt("Why? The customer will see this (e.g. \"We could not find this transaction ID\").", "We could not find this transaction"); if (reason === null) return; }
        b.disabled = true;
        api("/api/admin/orders/" + encodeURIComponent(o.id) + "/payments/" + b.dataset.pay, { body: { decision: d, reason: reason } })
          .then(function (n) { toast(d === "confirm" ? "Payment confirmed. The order is marked paid." : "Payment marked as not received."); renderOrder(n); loadOrders(); refreshReviewCount(); })
          .catch(function (e) { toast(e.message, true); b.disabled = false; });
      };
    });
    $$("[data-proof]", $("#odBody")).forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        api("/api/admin/orders/" + encodeURIComponent(o.id) + "/payments/" + b.dataset.proof + "/proof").then(function (r) {
          $('[data-proofbox="' + b.dataset.proof + '"]').innerHTML = '<img class="proof" alt="Payment screenshot" src="' + esc(r.image) + '">';
        }).catch(function (e) { toast(e.message, true); b.disabled = false; });
      };
    });
  }

  /* ---------------- Assistant ---------------- */
  var log = $("#aLog");
  function scrollLog() { log.scrollTop = log.scrollHeight; }
  function botSay(text) { log.insertAdjacentHTML("beforeend", '<div class="msg msg--bot">' + esc(text) + "</div>"); scrollLog(); }

  function renderThumbs() {
    $("#aThumbs").innerHTML = state.chatImgs.map(function (n, i) { return '<span><img src="' + state.staged[n].small + '" alt=""><button type="button" data-i="' + i + '" aria-label="Remove">×</button></span>'; }).join("");
  }
  $("#aThumbs").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { state.chatImgs.splice(Number(b.dataset.i), 1); renderThumbs(); } });
  $("#aFile").addEventListener("change", function () {
    var files = Array.prototype.slice.call(this.files, 0, 3); this.value = "";
    Promise.all(files.map(function (f) { return processPhoto(f, "new-product"); })).then(function (ps) {
      ps.forEach(function (p) { state.chatImgs.push(p.name); }); state.chatImgs = state.chatImgs.slice(-3); renderThumbs();
    }).catch(function (e) { toast(e.message, true); });
  });
  var input = $("#aInput");
  input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(140, input.scrollHeight) + "px"; });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 700px)").matches) { e.preventDefault(); $("#aForm").requestSubmit(); } });
  $("#aSuggest").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (/photo/i.test(b.textContent)) { $("#aFile").click(); input.value = "Add this as a new product. Price: $"; input.focus(); return; }
    input.value = b.textContent; $("#aForm").requestSubmit();
  });

  $("#aForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var text = input.value.trim(), imgs = state.chatImgs.slice();
    if (!text && !imgs.length) return;
    if (!text) text = "Add this as a new product.";
    var sent = text + (imgs.length ? "\n\nPhotos attached: " + imgs.join(", ") : "");
    log.insertAdjacentHTML("beforeend", '<div class="msg msg--me">' + esc(text) + (imgs.length ? "<br>" + imgs.map(function (n) { return '<img src="' + state.staged[n].small + '" alt="">'; }).join("") : "") + "</div>");
    state.chat.push({ role: "user", content: sent });
    input.value = ""; input.style.height = "auto"; state.chatImgs = []; renderThumbs();
    $("#aSuggest").hidden = true;
    var typing = document.createElement("div"); typing.className = "typing"; typing.textContent = "Assistant is thinking…"; log.appendChild(typing); scrollLog();
    var btn = $('button[type="submit"]', this); btn.disabled = true;
    api("/api/admin/chat", { body: { messages: state.chat, images: imgs.map(function (n) { return state.staged[n].small; }) } }).then(function (r) {
      typing.remove();
      botSay(r.reply || "Here's what I suggest:");
      var good = r.changes.filter(function (c) { return !c.error; });
      state.chat.push({ role: "assistant", content: (r.reply || "") + (good.length ? "\n(Proposed: " + good.map(function (c) { return c.summary; }).join("; ") + ")" : "") });
      if (r.changes.length) renderChanges(r.changes);
    }).catch(function (err) {
      typing.remove(); state.chat.pop();
      log.insertAdjacentHTML("beforeend", '<div class="msg msg--err">' + esc(err.message) + "</div>"); scrollLog();
    }).then(function () { btn.disabled = false; });
  });

  var FIELD = { name: "Name", category: "Collection", sub: "Type", price: "Price", compareAt: "Old price", badge: "Label", soldOut: "Sold out", isNew: "New arrival", bestseller: "Bestseller",
    comingSoon: "Coming soon", short: "Short line", description: "Description", details: "Details", howTo: "How to use", benefits: "Benefits", claims: "Tags", images: "Photos", options: "Shades / sizes", featured: "Show first", brand: "Brand", sizeGuide: "Size guide" };
  function show(k, v) {
    if (v === undefined || v === null || v === "") return "—";
    if (k === "price" || k === "compareAt") return money(v);
    if (k === "options") return v.map(function (o) { return o.name + ": " + o.values.map(function (x) { return x.label; }).join(", "); }).join("; ");
    if (k === "images") return v.length + " photo" + (v.length === 1 ? "" : "s");
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (Array.isArray(v)) return v.join(", ");
    return String(v);
  }
  function diffTable(c) {
    var a = c.after || {}, b = c.before || {};
    var keys = Object.keys(FIELD).filter(function (k) { return c.op === "add_product" ? a[k] !== undefined : JSON.stringify(a[k]) !== JSON.stringify(b[k]); });
    if (!keys.length) return "";
    return "<table>" + keys.map(function (k) {
      return "<tr><td>" + FIELD[k] + "</td><td>" + (c.before ? '<span class="old">' + esc(show(k, b[k])) + "</span> → " : "") + esc(show(k, a[k])) + "</td></tr>";
    }).join("") + "</table>" + (c.op === "add_product" && a.images ? '<div class="thumbs" style="margin-top:6px">' + a.images.map(function (n) { return '<span><img src="' + esc(imgUrl(n, true)) + '" alt=""></span>'; }).join("") + "</div>" : "");
  }
  function renderChanges(changes) {
    var box = document.createElement("div"); box.className = "changes";
    var good = changes.filter(function (c) { return !c.error; });
    box.innerHTML = "<h4>Proposed changes</h4>" + changes.map(function (c) {
      return '<div class="change"><div class="sum">' + esc(c.summary || c.op) + "</div>" + (c.error ? '<div class="bad">Can\'t do this: ' + esc(c.error) + "</div>" : diffTable(c)) + "</div>";
    }).join("") + (good.length ? '<div class="row"><button class="btn btn--gold btn--sm" type="button" data-apply>Apply ' + (good.length > 1 ? "all " + good.length : "") + '</button><button class="btn btn--outline btn--sm" type="button" data-dismiss>Dismiss</button></div>' : "");
    log.appendChild(box); scrollLog();
    var apply = $("[data-apply]", box), dismiss = $("[data-dismiss]", box);
    if (dismiss) dismiss.onclick = function () { box.querySelector(".row").innerHTML = '<span class="muted small">Dismissed</span>'; state.chat.push({ role: "user", content: "(I dismissed those changes.)" }); };
    if (apply) apply.onclick = function () {
      apply.disabled = true;
      var send = good.map(function (c) { var x = Object.assign({}, c); delete x.before; delete x.after; delete x.summary; return x; });
      var names = [];
      good.forEach(function (c) { var p = c.product || c.set || {}; (p.images || []).forEach(function (n) { names.push(n); }); });
      api("/api/admin/apply", { body: { changes: send, newImages: stagedFor(names) } }).then(function (r) {
        box.classList.add("done");
        box.querySelector(".row").innerHTML = '<span class="tag tag--ok">Applied</span> <span class="muted small">' + esc(r.done.join(". ")) + (r.note ? ". " + esc(r.note) : "") + "</span>";
        state.chat.push({ role: "user", content: "(I applied those changes.)" });
        loadCatalog(); refreshReviewCount();
      }).catch(function (e) { toast(e.message, true); apply.disabled = false; });
    };
  }

  /* ---------------- Boot ---------------- */
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") $$(".sheet").forEach(function (s) { if (!s.hidden) closeSheet(s); }); });
  var saved = store(TOKEN_KEY);
  var exp = saved && Number(saved.split(".")[1]);
  if (API && saved && exp > Date.now() + 60000) { state.token = saved; start(); } else showLogin();
})();
