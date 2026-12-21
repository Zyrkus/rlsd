// Bio-Baukasten: Blöcke einer Bio-Seite (Tabelle link_blocks).
//   custom_link  Button mit Beschriftung und Ziel          { label, url, service? }
//   socials      Icon-Leiste                               { items: [{ service, url }] }
//   release      Karte zu einem Release des Workspace      { link_id }
//   heading      Zwischenüberschrift                       { text }
//   text         Textabsatz                                { text }
//   image        Bild, optional mit Ziel                   { url, alt?, href? }
// Jeder Klick läuft über /go/<link>/block/<block>[/<nr>] und wird je Block gezählt.
import { serviceInfo, iconSvg } from "./services.js";

export const BLOCK_KINDS = ["custom_link", "socials", "release", "heading", "text", "image"];
export const MAX_BLOCKS = 40;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HTTPS = /^https:\/\/[^\s<>"']+$/;
const SERVICE = /^[a-z_]{2,30}$/;
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Prüft und bereinigt die Blöcke aus dem Editor. Gibt { errors, blocks } zurück.
export function sanitizeBlocks(input) {
  const errors = [];
  const list = Array.isArray(input) ? input.slice(0, MAX_BLOCKS) : [];
  const blocks = [];
  list.forEach((b, i) => {
    const n = `Block ${i + 1}`;
    if (!b || !BLOCK_KINDS.includes(b.kind)) { errors.push([`block-${i}`, `${n}: unbekannte Art.`]); return; }
    const d = b.data && typeof b.data === "object" ? b.data : {};
    let data;
    if (b.kind === "custom_link") {
      const url = str(d.url, 1000);
      if (!HTTPS.test(url)) { errors.push([`block-${i}`, `${n}: Bitte ein Ziel mit https:// angeben.`]); return; }
      const label = str(d.label, 60);
      if (!label) { errors.push([`block-${i}`, `${n}: Bitte eine Beschriftung angeben.`]); return; }
      data = { label, url, service: SERVICE.test(d.service || "") ? d.service : "" };
    } else if (b.kind === "socials") {
      const items = (Array.isArray(d.items) ? d.items : []).slice(0, 14)
        .map((it) => ({ service: SERVICE.test(it?.service || "") ? it.service : "", url: str(it?.url, 1000) }))
        .filter((it) => it.service && HTTPS.test(it.url));
      if (!items.length) { errors.push([`block-${i}`, `${n}: Mindestens ein Social-Link mit https:// nötig.`]); return; }
      data = { items };
    } else if (b.kind === "release") {
      if (!UUID.test(d.link_id || "")) { errors.push([`block-${i}`, `${n}: Bitte ein Release wählen.`]); return; }
      data = { link_id: d.link_id };
    } else if (b.kind === "heading" || b.kind === "text") {
      const text = str(d.text, b.kind === "heading" ? 80 : 600);
      if (!text) { errors.push([`block-${i}`, `${n}: Bitte einen Text eingeben.`]); return; }
      data = { text };
    } else {
      const url = str(d.url, 1000), href = str(d.href, 1000);
      if (!HTTPS.test(url)) { errors.push([`block-${i}`, `${n}: Bitte ein Bild hochladen oder eine Adresse mit https:// eintragen.`]); return; }
      if (href && !HTTPS.test(href)) { errors.push([`block-${i}`, `${n}: Das Bild-Ziel muss mit https:// beginnen.`]); return; }
      data = { url, alt: str(d.alt, 120), href };
    }
    blocks.push({ id: UUID.test(b.id || "") ? b.id : crypto.randomUUID(), position: blocks.length, kind: b.kind, data, visible: b.visible !== false });
  });
  return { errors, blocks };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// HTML der Blöcke. goHref(blockId, item) liefert die Tracking-Adresse, releases = { link_id: Release }, img = Bildadresse (ggf. über die eigene Domain)
export function renderBlocks(blocks, { goHref, releases = {}, scheme = "dark", img = (u) => u }) {
  const ink = (info) => (scheme === "dark" ? info.inkDark || info.color : info.ink || info.color);
  return (blocks || [])
    .filter((b) => b.visible !== false)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((b) => {
      const d = b.data || {};
      if (b.kind === "heading") return `<p class="choose block-heading">${esc(d.text)}</p>`;
      if (b.kind === "text") return `<p class="bio-text block-text">${esc(d.text)}</p>`;
      if (b.kind === "socials") {
        const links = (d.items || []).map((it, n) => {
          const info = serviceInfo(it.service);
          return `<a href="${esc(goHref(b.id, n))}" rel="nofollow" aria-label="${esc(info.label)}" style="--svc-ink:${ink(info)}">${iconSvg(it.service, 22)}</a>`;
        }).join("");
        return `<nav class="socials block-socials" aria-label="Social Media">${links}</nav>`;
      }
      if (b.kind === "custom_link") {
        const svc = d.service && d.service !== "custom" ? d.service : "custom";
        const info = serviceInfo(svc);
        return `<nav class="services block-link"><a class="svc" href="${esc(goHref(b.id))}" data-service="custom" rel="nofollow" style="--svc:${info.color};--svc-fg:${info.fg};--svc-ink:${ink(info)}">
        <span class="svc-badge" aria-hidden="true">${iconSvg(svc, 22)}</span><span class="svc-name">${esc(d.label || "Link")}</span><span class="svc-action">Öffnen</span></a></nav>`;
      }
      if (b.kind === "release") {
        const r = releases[d.link_id];
        if (!r) return "";
        return `<div class="releases block-release"><a class="rel" href="${esc(goHref(b.id))}">${
          r.cover_url ? `<img src="${esc(r.cover_url)}" alt="" loading="lazy" width="200" height="200">` : `<span class="rel-ph"></span>`
        }<b>${esc(r.title || r.slug)}</b>${r.artist ? `<small>${esc(r.artist)}</small>` : ""}</a></div>`;
      }
      if (b.kind === "image") {
        const im = `<img src="${esc(img(d.url))}" alt="${esc(d.alt || "")}" loading="lazy">`;
        return `<figure class="block-img">${d.href ? `<a href="${esc(goHref(b.id))}" rel="nofollow">${im}</a>` : im}</figure>`;
      }
      return "";
    })
    .join("\n");
}
