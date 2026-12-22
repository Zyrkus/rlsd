// Werbung über die Meta Marketing API: Kampagnen als pausierte Entwürfe anlegen und Budgetregeln anwenden.
// Sicherheitsregeln: Das Tool aktiviert nie etwas, erhöht nie ein Budget und fasst nur Kampagnen an, die es selbst angelegt hat.
import { select, insert, insertReturning, update, upsert } from "./supabase.js";
import { decryptSecret, encryptSecret } from "./tracking.js";

export const MAX_DAILY = 100; // harte Obergrenze je Tag in Kontowährung
const CURRENCIES = ["EUR", "CHF", "USD", "GBP"]; // alle mit Cent-Beträgen
export const COUNTRIES = ["DE", "AT", "CH", "NL", "BE", "LU", "FR", "IT", "ES", "PT", "PL", "CZ", "DK", "SE", "NO", "FI", "IE", "GB", "US"];

export class AdsError extends Error {
  constructor(message, field) { super(message); this.field = field; this.ads = true; }
}

const version = (env) => env.META_ADS_API_VERSION || "v26.0";

export async function graph(env, token, method, path, params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  const base = `https://graph.facebook.com/${version(env)}/${path}`;
  const res = await fetch(method === "GET" ? `${base}?${q}` : base, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }) },
    body: method === "GET" ? undefined : q.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    throw new AdsError(`Meta: ${String(e.error_user_msg || e.message || "Fehler " + res.status).slice(0, 300)}${e.error_subcode ? ` (Code ${e.code}/${e.error_subcode})` : ""}`);
  }
  return data;
}

export const MAX_VIDEO = 30_000_000;

// Video ins Werbekonto laden (multipart, deshalb nicht über graph())
export async function uploadVideo(env, ws, bytes, type) {
  const account = await getAccount(env, ws.id);
  if (!account) throw new AdsError("Zuerst das Meta-Werbekonto verbinden.");
  const token = await decryptSecret(env, account.token_enc);
  if (!token) throw new AdsError("Das gespeicherte Token ist nicht lesbar. Bitte neu eintragen.", "token");
  if (!/^video\/(mp4|webm)/.test(type || "")) throw new AdsError("Nur MP4 oder WebM.");
  if (!bytes.byteLength || bytes.byteLength > MAX_VIDEO) throw new AdsError("Das Video fehlt oder ist größer als 30 MB.");
  const form = new FormData();
  const name = "rlsd-" + crypto.randomUUID().slice(0, 8) + (type.startsWith("video/mp4") ? ".mp4" : ".webm");
  form.set("name", name);
  form.set("source", new Blob([bytes], { type }), name);
  const res = await fetch(`https://graph.facebook.com/${version(env)}/act_${account.ad_account_id}/advideos`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) throw new AdsError(`Meta: ${String(data.error?.error_user_msg || data.error?.message || "Fehler " + res.status).slice(0, 300)}`);
  return { id: data.id };
}

export async function videoStatus(env, ws, id) {
  const account = await getAccount(env, ws.id);
  if (!account || !/^\d{5,25}$/.test(id || "")) throw new AdsError("Video nicht gefunden.");
  const r = await graph(env, await decryptSecret(env, account.token_enc), "GET", id, { fields: "status" });
  return { ready: r.status?.video_status === "ready", error: r.status?.video_status === "error" };
}

const money = (v, min, max, field, label) => {
  const n = Math.round(Number(String(v ?? "").replace(",", ".")) * 100) / 100;
  if (!Number.isFinite(n) || n < min || n > max) throw new AdsError(`${label}: eine Zahl zwischen ${min} und ${max}.`, field);
  return n;
};

// Stock-Fotos von Pexels (kostenlos, Schlüssel als Secret). Bilder laufen über /img, damit sie im Canvas nutzbar sind.
export async function stockSearch(env, query, proxy) {
  if (!env.PEXELS_API_KEY) return { configured: false, photos: [] };
  const q = String(query || "").trim().slice(0, 80);
  if (!q) return { configured: true, photos: [] };
  const res = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&locale=de-DE&per_page=18`, { headers: { Authorization: env.PEXELS_API_KEY } });
  if (!res.ok) throw new AdsError(res.status === 429 ? "Pexels-Limit erreicht. Bitte später noch einmal." : `Pexels antwortet mit Fehler ${res.status}.`);
  const data = await res.json();
  return {
    configured: true,
    photos: await Promise.all((data.photos || []).map(async (p) => ({
      thumb: await proxy(p.src.medium), full: await proxy(p.src.large2x), by: p.photographer, url: p.url, alt: p.alt,
    }))),
  };
}

export async function getAccount(env, wsId) {
  const [a] = await select(env, "ad_accounts", `select=*&workspace_id=eq.${wsId}`);
  return a || null;
}
export const publicAccount = (a) => a && { ...a, token_enc: undefined, has_token: !!a.token_enc };

export async function saveAccount(env, ws, body) {
  const old = await getAccount(env, ws.id);
  const id = String(body.ad_account_id || "").trim().replace(/^act_/, "");
  if (!/^\d{5,25}$/.test(id)) throw new AdsError("Werbekonto-ID: nur Ziffern.", "ad_account_id");
  const page = String(body.page_id || "").trim();
  if (!/^\d{5,25}$/.test(page)) throw new AdsError("Seiten-ID: nur Ziffern.", "page_id");
  const ig = String(body.instagram_id || "").trim();
  if (ig && !/^\d{5,25}$/.test(ig)) throw new AdsError("Instagram-ID: nur Ziffern oder leer.", "instagram_id");
  const dsa = String(body.dsa_name || "").trim().slice(0, 100);
  if (!dsa) throw new AdsError("Name für Werbetreibenden und Zahler fehlt (EU-Pflicht).", "dsa_name");
  const token = String(body.token || "").trim() || (old ? await decryptSecret(env, old.token_enc) : "");
  if (!token) throw new AdsError("Zugriffstoken fehlt.", "token");
  const acc = await graph(env, token, "GET", `act_${id}`, { fields: "name,currency" });
  if (!CURRENCIES.includes(acc.currency)) throw new AdsError(`Kontowährung ${acc.currency} wird noch nicht unterstützt.`, "ad_account_id");
  await upsert(env, "ad_accounts", [{
    workspace_id: ws.id, ad_account_id: id, page_id: page, instagram_id: ig || null, dsa_name: dsa,
    token_enc: await encryptSecret(env, token), currency: acc.currency, updated_at: new Date().toISOString(),
  }], "workspace_id");
  return { name: acc.name, currency: acc.currency };
}

export async function saveRules(env, ws, body) {
  if (!(await getAccount(env, ws.id))) throw new AdsError("Zuerst das Meta-Werbekonto verbinden.");
  await update(env, "ad_accounts", `workspace_id=eq.${ws.id}`, {
    max_cost_per_fan: money(body.max_cost_per_fan, 0.05, 100, "max_cost_per_fan", "Höchstkosten je Fan"),
    min_spend: money(body.min_spend, 1, 1000, "min_spend", "Mindestausgabe"),
    max_total: money(body.max_total, 1, 10000, "max_total", "Gesamtbudget"),
    auto_pause: body.auto_pause === true,
  });
}

// Baut die Meta-Parameter. Rein, damit es sich testen lässt.
export function campaignPayloads({ name, goal, pixelId, clickEvent, daily, countries, ageMin, ageMax, dsaName }) {
  const conversions = goal === "conversions";
  const custom = conversions && clickEvent === "custom";
  const promoted = custom ? { pixel_id: pixelId, custom_event_type: "OTHER", custom_event_str: "SpotifyClick" } : { pixel_id: pixelId, custom_event_type: "LEAD" };
  return {
    campaign: {
      name, status: "PAUSED", special_ad_categories: [], is_adset_budget_sharing_enabled: false,
      objective: !conversions ? "OUTCOME_TRAFFIC" : custom ? "OUTCOME_SALES" : "OUTCOME_LEADS",
    },
    adset: {
      name, status: "PAUSED", billing_event: "IMPRESSIONS", bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      daily_budget: Math.round(daily * 100),
      optimization_goal: conversions ? "OFFSITE_CONVERSIONS" : "LINK_CLICKS",
      ...(conversions ? { promoted_object: promoted } : { destination_type: "WEBSITE" }),
      targeting: { geo_locations: { countries }, age_min: ageMin, age_max: ageMax, targeting_automation: { advantage_audience: 0 } },
      dsa_beneficiary: dsaName, dsa_payor: dsaName,
    },
  };
}

export async function createCampaign(env, ws, link, linkUrl, body, tracking) {
  const account = await getAccount(env, ws.id);
  if (!account) throw new AdsError("Zuerst das Meta-Werbekonto verbinden.");
  const token = await decryptSecret(env, account.token_enc);
  if (!token) throw new AdsError("Das gespeicherte Token ist nicht lesbar. Bitte neu eintragen.", "token");
  const goal = body.goal === "conversions" ? "conversions" : "traffic";
  if (goal === "conversions" && !tracking.meta?.id) throw new AdsError("Für dieses Ziel fehlt der Meta Pixel unter Tracking.", "goal");
  const daily = money(body.daily_budget, 1, MAX_DAILY, "daily_budget", "Tagesbudget");
  const countries = [...new Set((Array.isArray(body.countries) ? body.countries : []).filter((c) => COUNTRIES.includes(c)))];
  if (!countries.length) throw new AdsError("Bitte mindestens ein Land wählen.", "countries");
  const ageMin = Math.min(65, Math.max(18, parseInt(body.age_min, 10) || 18));
  const ageMax = Math.min(65, Math.max(ageMin, parseInt(body.age_max, 10) || 65));
  const text = String(body.text || "").trim().slice(0, 500);
  const headline = String(body.headline || "").trim().slice(0, 80);
  if (!text || !headline) throw new AdsError("Anzeigentext und Überschrift fehlen.", !text ? "text" : "headline");
  const image = String(body.image || "").replace(/^data:image\/jpeg;base64,/, "");
  if (!/^[A-Za-z0-9+/=]{1000,}$/.test(image) || image.length > 4_000_000) throw new AdsError("Das Werbemittel fehlt oder ist zu groß.");

  const videoId = String(body.video_id || "");
  if (videoId && !/^\d{5,25}$/.test(videoId)) throw new AdsError("Das Video ist ungültig.");

  const utm = "rlsd-" + crypto.randomUUID().slice(0, 8);
  const name = `${link.title || link.slug} · ${new Date().toISOString().slice(0, 10)} · ${utm}`;
  const url = `${linkUrl}?utm_source=meta&utm_medium=paid&utm_campaign=${utm}`;
  const p = campaignPayloads({ name, goal, pixelId: tracking.meta?.id, clickEvent: tracking.meta?.clickEvent, daily, countries, ageMin, ageMax, dsaName: account.dsa_name });
  const act = `act_${account.ad_account_id}`;

  const campaign = await graph(env, token, "POST", `${act}/campaigns`, p.campaign);
  try {
    const adset = await graph(env, token, "POST", `${act}/adsets`, { ...p.adset, campaign_id: campaign.id });
    const up = await graph(env, token, "POST", `${act}/adimages`, { bytes: image, name: `${utm}.jpg` });
    const hash = Object.values(up.images || {})[0]?.hash;
    if (!hash) throw new AdsError("Meta hat das Bild nicht angenommen.");
    const creative = await graph(env, token, "POST", `${act}/adcreatives`, {
      name,
      object_story_spec: {
        page_id: account.page_id,
        ...(account.instagram_id ? { instagram_user_id: account.instagram_id } : {}),
        ...(videoId
          ? { video_data: { video_id: videoId, image_hash: hash, message: text, title: headline, call_to_action: { type: "LISTEN_NOW", value: { link: url } } } }
          : { link_data: { image_hash: hash, link: url, message: text, name: headline, call_to_action: { type: "LISTEN_NOW", value: { link: url } } } }),
      },
    });
    await graph(env, token, "POST", `${act}/ads`, { name, adset_id: adset.id, status: "PAUSED", creative: { creative_id: creative.id } });
  } catch (e) {
    // Halb angelegte Kampagne wieder entfernen, damit im Werbekonto nichts Unfertiges liegen bleibt
    await graph(env, token, "DELETE", campaign.id).catch((x) => console.error(x));
    throw e;
  }
  const [row] = await insertReturning(env, "ad_campaigns", [{
    workspace_id: ws.id, link_id: link.id, name, utm, meta_campaign_id: campaign.id, daily_budget: daily, countries: countries.join(","),
  }]);
  await log(env, ws.id, row.id, "angelegt", `Pausiert angelegt, ${daily} ${account.currency} pro Tag, ${countries.join(", ")}`);
  return row;
}

export const log = (env, wsId, campaignId, action, detail) => insert(env, "ad_log", [{ workspace_id: wsId, campaign_id: campaignId, action, detail }]);

// Regel: Gesamtbudget erreicht, oder genug ausgegeben und die Kosten je klickendem Fan liegen über der Grenze.
export function judge({ spend, fans }, rules) {
  const s = Number(spend) || 0;
  if (s >= Number(rules.max_total)) return { pause: true, reason: `Gesamtbudget erreicht (${s.toFixed(2)} von ${Number(rules.max_total).toFixed(2)})` };
  if (s < Number(rules.min_spend)) return { pause: false, reason: "Noch zu wenig ausgegeben für ein Urteil" };
  if (!fans) return { pause: true, reason: `${s.toFixed(2)} ausgegeben, noch kein Klick auf einen Dienst` };
  const per = s / fans;
  if (per > Number(rules.max_cost_per_fan)) return { pause: true, reason: `${per.toFixed(2)} je Fan, Grenze ${Number(rules.max_cost_per_fan).toFixed(2)}` };
  return { pause: false, reason: `${per.toFixed(2)} je Fan, im Rahmen` };
}

// Eindeutige Fans, die nach der Anzeige auf einen Dienst geklickt haben (eigene Messung, unabhängig vom Pixel).
// Seitenweise laden: Supabase liefert höchstens 1000 Zeilen je Anfrage.
async function countFans(env, c) {
  if (!c.link_id) return 0;
  const seen = new Set();
  for (let page = 0; page < 20; page++) {
    const rows = await select(env, "clicks", `select=id,visitor&link_id=eq.${c.link_id}&utm_campaign=eq.${c.utm}&order=id&limit=1000&offset=${page * 1000}`);
    for (const r of rows) seen.add(r.visitor || r.id);
    if (rows.length < 1000) break;
  }
  return seen.size;
}

export async function pauseCampaign(env, token, c, action, detail) {
  await graph(env, token, "POST", c.meta_campaign_id, { status: "PAUSED" });
  await update(env, "ad_campaigns", `id=eq.${c.id}`, { status: "PAUSED" });
  await log(env, c.workspace_id, c.id, action, detail);
}

// Status und Ausgaben aller Kampagnen des Werbekontos mit möglichst wenigen Anfragen
async function metaCampaigns(env, token, adAccountId) {
  const found = new Map();
  let after;
  for (let page = 0; page < 5; page++) {
    const r = await graph(env, token, "GET", `act_${adAccountId}/campaigns`, { fields: "id,status,insights.date_preset(maximum){spend}", limit: 200, after });
    for (const c of r.data || []) found.set(c.id, c);
    after = r.paging?.next ? r.paging.cursors?.after : null;
    if (!after) break;
  }
  return found;
}

// Holt Ausgaben und Status, wendet die Regeln an. apply=false: nur anzeigen, was passieren würde.
export async function checkWorkspace(env, account, { apply = false } = {}) {
  const token = await decryptSecret(env, account.token_enc);
  if (!token) throw new AdsError("Das gespeicherte Token ist nicht lesbar.", "token");
  const campaigns = await select(env, "ad_campaigns", `select=*&workspace_id=eq.${account.workspace_id}&order=created_at.desc&limit=50`);
  if (!campaigns.length) return [];
  const remote = await metaCampaigns(env, token, account.ad_account_id);
  const results = [];
  for (const c of campaigns) {
    const info = remote.get(c.meta_campaign_id);
    if (!info) {
      results.push({ id: c.id, error: "Im Werbekonto nicht gefunden (gelöscht oder archiviert)." });
      continue;
    }
    const spend = Number(info.insights?.data?.[0]?.spend || 0);
    const status = info.status;
    // Unveränderte, ruhende Kampagnen nicht neu zählen (spart Anfragen)
    const idle = status !== "ACTIVE" && status === c.status && spend === Number(c.spend);
    const fans = idle ? c.fans : await countFans(env, c);
    if (!idle) await update(env, "ad_campaigns", `id=eq.${c.id}`, { spend, fans, status, checked_at: new Date().toISOString() });
    const verdict = judge({ spend, fans }, account);
    const due = verdict.pause && status === "ACTIVE";
    let error;
    if (due && apply) {
      // Ein Fehler bei einer Kampagne darf die übrigen nicht aufhalten
      await pauseCampaign(env, token, c, "automatisch pausiert", verdict.reason).catch(async (e) => {
        if (!e.ads) throw e;
        error = e.message;
        await log(env, account.workspace_id, c.id, "Fehler beim Pausieren", e.message);
      });
    }
    const paused = due && apply && !error;
    results.push({ id: c.id, spend, fans, status: paused ? "PAUSED" : status, reason: verdict.reason, would_pause: due, paused, error });
  }
  return results;
}

// Stündlicher Lauf. Jeder Workspace höchstens alle 50 Minuten, auch wenn der Endpunkt öfter aufgerufen wird.
export async function tick(env, now = Date.now()) {
  const before = encodeURIComponent(new Date(now - 50 * 60e3).toISOString());
  const accounts = await select(env, "ad_accounts", `select=workspace_id&auto_pause=eq.true&limit=50`);
  let done = 0;
  for (const a of accounts) {
    const claimed = await update(env, "ad_accounts", `workspace_id=eq.${a.workspace_id}&auto_pause=eq.true&or=(checked_at.is.null,checked_at.lt.${before})`, { checked_at: new Date(now).toISOString() });
    if (!claimed?.length) continue;
    try {
      await checkWorkspace(env, claimed[0], { apply: true });
    } catch (e) {
      console.error(e);
      await log(env, a.workspace_id, null, "Fehler", String(e.message).slice(0, 300)).catch(() => {});
    }
    done++;
  }
  return done;
}
