// Teilen-Seite am Handy (Ziel des QR-Codes): nur die Bilder und der öffentliche Link, ohne Anmeldung.
(function () {
  "use strict";
  var app = document.getElementById("app");

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    Array.prototype.slice.call(arguments, 2).forEach(function add(c) {
      if (Array.isArray(c)) c.forEach(add);
      else if (c !== null && c !== undefined && c !== false) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }
  function toast(text, kind) {
    var t = h("div", { class: "toast" + (kind ? " " + kind : ""), text: text });
    document.getElementById("toasts").appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function copy(text, done) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
      function () { toast(done || "Link kopiert"); },
      function () { window.prompt("Kopieren:", text); }
    );
  }
  function slugify(s) {
    return String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  }
  function message(text) {
    app.innerHTML = "";
    app.appendChild(h("main", { class: "share-page" }, h("p", { text: text })));
  }
  function load() {
    fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: location.hash.slice(1) }) })
      .then(function (res) { return res.json().then(function (d) { if (!res.ok) throw new Error(d.error); return d; }); })
      .then(function (d) {
        var page = function (title, body) {
          app.innerHTML = "";
          app.appendChild(h("main", { class: "share-page" },
            h("header", null, h("b", { text: d.brand })),
            h("h1", { text: "Teilen: " + (d.link.title || d.link.slug) }), body));
          return { close: function () {} };
        };
        window.rlsdShare.open(d.link, d.url, { h: h, modal: page, toast: toast, copy: copy, slugify: slugify });
      })
      .catch(function (err) { message(err.message || "Das hat nicht geklappt. Bitte die Seite neu laden."); });
  }
  window.addEventListener("hashchange", load);
  load();
})();
