// Nutzerkonten und Rollen.
// Anmeldung per E-Mail-Code über Supabase Auth (kein Passwort), Konten und Rollen in den Tabellen
// app_users und members. Betreiber (Secret OPERATOR_EMAILS, kommagetrennt) sehen und verwalten alles.
import { select, insertReturning, update, remove } from "./supabase.js";
import { loadAccounts } from "./accounts.js";

export const ROLES = ["viewer", "editor", "admin", "owner"];
const RANK = Object.fromEntries(ROLES.map((r, i) => [r, i + 1]));
export const rank = (role) => RANK[role] || 0;

export const normEmail = (v) => String(v || "").trim().toLowerCase();
export const validEmail = (v) => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 200;

export function operatorEmails(env) {
  return new Set(String(env.OPERATOR_EMAILS || "").split(",").map(normEmail).filter(Boolean));
}
export const isOperatorEmail = (env, email) => operatorEmails(env).has(normEmail(email));

const base = (env) => (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
const serviceHeaders = (env) => {
  const key = (env.SUPABASE_SERVICE_KEY || "").trim();
  return {
    apikey: key,
    ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };
};

// Schritt 1: Code per E-Mail senden. Antwortet immer gleich, damit niemand erfahren kann, welche Adressen Konten haben.
export async function sendLoginCode(env, emailRaw) {
  const email = normEmail(emailRaw);
  if (!validEmail(email)) return { ok: false, error: "Bitte eine gültige E-Mail-Adresse eingeben." };
  if (!env.SUPABASE_ANON_KEY) throw new Error("SUPABASE_ANON_KEY ist nicht gesetzt.");
  const operator = isOperatorEmail(env, email);
  let known = operator;
  if (!known) {
    const [u] = await select(env, "app_users", `select=id,disabled&email=eq.${encodeURIComponent(email)}&limit=1`);
    known = !!u && !u.disabled;
  }
  if (known) {
    const res = await fetch(`${base(env)}/auth/v1/otp`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_ANON_KEY.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ email, create_user: operator }),
    });
    if (!res.ok) console.error("OTP senden fehlgeschlagen", res.status, await res.text());
  }
  return { ok: true };
}

// Schritt 2: Code prüfen. Gibt { uid, email } zurück oder null.
export async function verifyLoginCode(env, emailRaw, codeRaw) {
  const email = normEmail(emailRaw);
  const code = String(codeRaw || "").replace(/\s+/g, "");
  if (!validEmail(email) || !/^\d{6,10}$/.test(code)) return null;
  // Codes aus der Mail gelten als Typ „email“, vom Betreiber erzeugte (generate_link) je nach Version als „magiclink“
  let res = null;
  for (const type of ["email", "magiclink"]) {
    res = await fetch(`${base(env)}/auth/v1/verify`, {
      method: "POST",
      headers: { apikey: env.SUPABASE_ANON_KEY.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ type, email, token: code }),
    });
    if (res.ok) break;
  }
  if (!res || !res.ok) return null;
  const data = await res.json().catch(() => null);
  const uid = data?.user?.id;
  if (!uid) return null;
  const operator = isOperatorEmail(env, email);
  const [row] = await select(env, "app_users", `select=id,disabled&id=eq.${uid}&limit=1`);
  if (row?.disabled) return null;
  if (!operator && !row) return null;
  if (row) await update(env, "app_users", `id=eq.${uid}`, { last_login_at: new Date().toISOString() }).catch(() => {});
  return { uid, email };
}

// Prüft die Session bei jeder Anfrage frisch: Rollen, Sperren und Entfernen wirken sofort.
// Rückgabe: { op, email, uid, roles: { [workspace_id]: role } } oder null.
export async function loadAccess(env, session) {
  if (!session) return null;
  if (session.op) return { op: true, email: session.email || null, uid: null, roles: {} };
  const [user] = await select(env, "app_users", `select=id,email,name,disabled,is_operator&id=eq.${session.uid}&limit=1`);
  if (user?.disabled) return null;
  const operator = isOperatorEmail(env, session.email) || !!user?.is_operator;
  if (!user && !operator) return null;
  if (operator) return { op: true, email: session.email, uid: session.uid, roles: {} };
  const rows = await select(env, "members", `select=workspace_id,role&user_id=eq.${session.uid}`);
  const roles = Object.fromEntries(rows.map((r) => [r.workspace_id, r.role]));
  // Label-Verwalter sind Besitzer aller Workspaces ihres Kontos
  const accounts = await loadAccounts(env, session.uid);
  for (const a of accounts) for (const id of a.workspaceIds) roles[id] = "owner";
  return { op: false, email: user.email, name: user.name || null, uid: session.uid, roles, accounts };
}

export const roleIn = (access, wsId) => (access.op ? "owner" : access.roles[wsId] || null);
export const can = (access, wsId, min) => access.op || rank(access.roles[wsId]) >= rank(min);
export const canAnywhere = (access, min) => access.op || Object.values(access.roles).some((r) => rank(r) >= rank(min));

// ---------- Mitglieder eines Workspace ----------
export async function listMembers(env, wsId) {
  const rows = await select(env, "members", `select=user_id,role,created_at&workspace_id=eq.${wsId}&order=created_at.asc`);
  if (!rows.length) return [];
  const users = await select(env, "app_users", `select=id,email,name,disabled,last_login_at&id=in.(${rows.map((r) => r.user_id).join(",")})`);
  const byId = Object.fromEntries(users.map((u) => [u.id, u]));
  return rows.map((r) => ({
    user_id: r.user_id,
    role: r.role,
    email: byId[r.user_id]?.email || "?",
    name: byId[r.user_id]?.name || null,
    disabled: !!byId[r.user_id]?.disabled,
    last_login_at: byId[r.user_id]?.last_login_at || null,
  }));
}

// Legt (falls nötig) das Konto in Supabase Auth und app_users an und gibt die Nutzer-ID zurück.
async function ensureUser(env, email, name) {
  const [existing] = await select(env, "app_users", `select=id,disabled&email=eq.${encodeURIComponent(email)}&limit=1`);
  if (existing) return existing;
  let id = null;
  const res = await fetch(`${base(env)}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders(env),
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (res.ok) {
    id = (await res.json()).id;
  } else {
    // Adresse gibt es in Supabase Auth schon (z. B. Betreiber) – ID heraussuchen
    for (let page = 1; page <= 10 && !id; page++) {
      const r = await fetch(`${base(env)}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: serviceHeaders(env) });
      if (!r.ok) break;
      const list = (await r.json()).users || [];
      id = list.find((u) => normEmail(u.email) === email)?.id || null;
      if (list.length < 200) break;
    }
    if (!id) throw new Error(`Konto für ${email} konnte nicht angelegt werden (${res.status}).`);
  }
  const [row] = await insertReturning(env, "app_users", [{ id, email, name: name || null }]);
  return row;
}

export async function addMember(env, wsId, emailRaw, role, name) {
  const email = normEmail(emailRaw);
  const user = await ensureUser(env, email, name);
  const rows = await select(env, "members", `select=user_id&workspace_id=eq.${wsId}&user_id=eq.${user.id}`);
  if (rows.length) return { already: true, user_id: user.id };
  await insertReturning(env, "members", [{ workspace_id: wsId, user_id: user.id, role }]);
  return { already: false, user_id: user.id };
}

export const setMemberRole = (env, wsId, userId, role) =>
  update(env, "members", `workspace_id=eq.${wsId}&user_id=eq.${userId}`, { role });

export const removeMember = (env, wsId, userId) => remove(env, "members", `workspace_id=eq.${wsId}&user_id=eq.${userId}`);

export async function countOwners(env, wsId) {
  const rows = await select(env, "members", `select=user_id&workspace_id=eq.${wsId}&role=eq.owner`);
  return rows.length;
}

// ---------- Alle Nutzer (nur Betreiber) ----------
export async function listAllUsers(env) {
  const users = await select(env, "app_users", "select=id,email,name,disabled,is_operator,created_at,last_login_at&order=email.asc&limit=1000");
  if (!users.length) return [];
  const members = await select(env, "members", "select=workspace_id,user_id,role&limit=5000");
  const wss = await select(env, "workspaces", "select=id,slug,name&limit=1000");
  const wsById = Object.fromEntries(wss.map((w) => [w.id, w]));
  return users.map((u) => ({
    ...u,
    env_operator: isOperatorEmail(env, u.email),
    operator: isOperatorEmail(env, u.email) || !!u.is_operator,
    memberships: members.filter((m) => m.user_id === u.id && wsById[m.workspace_id]).map((m) => ({ slug: wsById[m.workspace_id].slug, name: wsById[m.workspace_id].name, role: m.role })),
  }));
}

// Konto in Supabase Auth anpassen (E-Mail ändern). Gibt null bei Erfolg zurück, sonst eine Fehlermeldung.
export async function authSetEmail(env, id, email) {
  const res = await fetch(`${base(env)}/auth/v1/admin/users/${id}`, {
    method: "PUT",
    headers: serviceHeaders(env),
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (res.ok) return null;
  const t = await res.text().catch(() => "");
  console.error("Auth-E-Mail ändern fehlgeschlagen", res.status, t);
  return res.status === 422 ? "Diese E-Mail-Adresse ist in der Anmeldung schon vergeben." : "Die Anmeldung konnte nicht geändert werden.";
}

export async function authDeleteUser(env, id) {
  const res = await fetch(`${base(env)}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: serviceHeaders(env) });
  if (!res.ok && res.status !== 404) console.error("Auth-Konto löschen fehlgeschlagen", res.status);
}

export async function createUser(env, emailRaw, name, isOperator = false) {
  const user = await ensureUser(env, normEmail(emailRaw), name);
  if (isOperator) await update(env, "app_users", `id=eq.${user.id}`, { is_operator: true });
  return user;
}

export async function deleteUserRows(env, id) {
  await remove(env, "members", `user_id=eq.${id}`);
  await remove(env, "app_users", `id=eq.${id}`);
}

// Anmelde-Code erzeugen, ohne dass Supabase eine Mail verschickt (Betreiber gibt ihn selbst weiter).
// Nützlich, wenn der Mailversand klemmt oder für Testkonten. Der Code gilt eine Stunde.
export async function generateLoginCode(env, emailRaw) {
  const res = await fetch(`${base(env)}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: serviceHeaders(env),
    body: JSON.stringify({ type: "magiclink", email: normEmail(emailRaw) }),
  });
  if (!res.ok) { console.error("Code erzeugen fehlgeschlagen", res.status, await res.text().catch(() => "")); return null; }
  const data = await res.json().catch(() => null);
  return data?.email_otp || data?.properties?.email_otp || null;
}
