/* המתכונים של מירב — standalone PWA
   Data: cookbook.json + photos.zip in Google Drive folder "אפליקציית המתכונים".
   User state: recipe-app-state.json (app-created, drive.file) + IndexedDB offline copy. */
"use strict";

const CLIENT_ID = "814310039984-00bn2epv3226cc1l3aku5j2tu7accjl6.apps.googleusercontent.com";
const SCOPES = "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file";
const DRIVE_FOLDER_NAME = "אפליקציית המתכונים";
const COOKBOOK_FILE = "cookbook.json";
const PHOTOS_FILE = "photos.zip";
const STATE_FILE = "recipe-app-state.json";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";

const LOCAL_MODE = (typeof location !== "undefined" &&
  (new URLSearchParams(location.search).has("local") || CLIENT_ID.startsWith("REPLACE")));

/* ---------- pure helpers (also unit-tested under Node) ---------- */

function displayTitle(title) {
  return String(title || "").replace(/\s*\((?:חלקי|לפי הטעם)\)\s*$/, "").trim();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function inlineMd(s) {
  return escapeHtml(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

/* Classify one body line. Returns {kind, text, num?} */
function classifyLine(raw) {
  const line = raw.trim();
  if (!line) return { kind: "blank" };
  let m = line.match(/^#{1,6}\s+(.*)$/);
  if (m) return { kind: "heading", text: m[1].replace(/\*\*/g, "") };
  m = line.match(/^\*\*([^*]+):\*\*\s*(.*)$/);
  if (m) {
    if (!m[2]) return { kind: "heading", text: m[1] + ":" };
    return { kind: "meta", label: m[1], text: m[2] };
  }
  m = line.match(/^\*\*([^*]+)\*\*$/);
  if (m) return { kind: "heading", text: m[1] };
  m = line.match(/^>\s?(.*)$/);
  if (m) return { kind: "note", text: m[1] };
  m = line.match(/^[-*•]\s+(.*)$/);
  if (m) return { kind: "item", text: m[1] };
  m = line.match(/^(\d+)[.)]\s+(.*)$/);
  if (m) return { kind: "step", num: m[1], text: m[2] };
  return { kind: "para", text: line };
}

/* Render recipe body to HTML. checkedSet: Set of raw line indexes. */
function renderBodyHtml(body, checkedSet) {
  const lines = String(body || "").split("\n");
  let html = "";
  lines.forEach((raw, i) => {
    const c = classifyLine(raw);
    if (c.kind === "blank") return;
    if (c.kind === "heading") html += `<h3>${inlineMd(c.text)}</h3>`;
    else if (c.kind === "meta") html += `<p><strong>${escapeHtml(c.label)}:</strong> ${inlineMd(c.text)}</p>`;
    else if (c.kind === "note") html += `<div class="note-box">${inlineMd(c.text)}</div>`;
    else if (c.kind === "item" || c.kind === "step") {
      const done = checkedSet && checkedSet.has(i) ? " done" : "";
      const num = c.kind === "step" ? `<span class="step-num">${escapeHtml(c.num)}. </span>` : "";
      html += `<div class="check-row${done}" data-line="${i}" role="checkbox" aria-checked="${done ? "true" : "false"}"><span class="check-box"></span><span class="check-text">${num}${inlineMd(c.text)}</span></div>`;
    } else html += `<p>${inlineMd(c.text)}</p>`;
  });
  return html;
}

function cleanBodyForShare(body) {
  const out = [];
  for (const raw of String(body || "").split("\n")) {
    const c = classifyLine(raw);
    if (c.kind === "blank") { out.push(""); continue; }
    if (c.kind === "heading") out.push("*" + c.text.replace(/\*\*/g, "") + "*");
    else if (c.kind === "meta") out.push("*" + c.label + ":* " + c.text.replace(/\*\*([^*]+)\*\*/g, "*$1*"));
    else if (c.kind === "note") out.push(c.text.replace(/\*\*([^*]+)\*\*/g, "*$1*"));
    else if (c.kind === "item") out.push("- " + c.text.replace(/\*\*([^*]+)\*\*/g, "*$1*"));
    else if (c.kind === "step") out.push(c.num + ". " + c.text.replace(/\*\*([^*]+)\*\*/g, "*$1*"));
    else out.push(c.text.replace(/\*\*([^*]+)\*\*/g, "*$1*"));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function shareText(recipe) {
  return "*" + displayTitle(recipe.title) + "*\nקטגוריה: " + recipe.cat + "\n\n" + cleanBodyForShare(recipe.body);
}

function composeBody(ingText, stepsText) {
  const ing = String(ingText || "").split("\n").map(s => s.trim()).filter(Boolean)
    .map(s => (/^[-*•]\s+/.test(s) ? "- " + s.replace(/^[-*•]\s+/, "") : "- " + s));
  const steps = String(stepsText || "").split("\n").map(s => s.trim()).filter(Boolean)
    .map((s, i) => (i + 1) + ". " + s.replace(/^\d+[.)]\s+/, ""));
  let body = "";
  if (ing.length) body += "**מרכיבים:**\n" + ing.join("\n");
  if (steps.length) body += (body ? "\n\n" : "") + "**אופן ההכנה:**\n" + steps.join("\n");
  return body;
}

function parseBodyToTexts(body) {
  const ing = [], steps = [];
  let section = "";
  for (const raw of String(body || "").split("\n")) {
    const c = classifyLine(raw);
    if (c.kind === "heading") {
      if (/מרכיבים|מצרכים/.test(c.text)) section = "ing";
      else if (/הכנה|הוראות/.test(c.text)) section = "steps";
      else section = "";
      continue;
    }
    if (c.kind === "item" && section === "ing") ing.push(c.text);
    else if ((c.kind === "step" || c.kind === "item" || c.kind === "para") && section === "steps") steps.push(c.text);
  }
  return { ingText: ing.join("\n"), stepsText: steps.join("\n") };
}

function emptyState() {
  return { favorites: [], checked: {}, addedRecipes: [], deletedAdded: [], updatedAt: 0 };
}

function unionArr(a, b) {
  const out = [], seen = new Set();
  for (const x of [...(a || []), ...(b || [])]) {
    const k = typeof x === "object" ? JSON.stringify(x) : x;
    if (!seen.has(k)) { seen.add(k); out.push(x); }
  }
  return out;
}

/* Merge two states: favorites union, checked union per recipe,
   addedRecipes union by id (newer updatedAt/createdAt wins), deletedAdded union. */
function mergeStates(a, b) {
  a = Object.assign(emptyState(), a || {});
  b = Object.assign(emptyState(), b || {});
  const deleted = unionArr(a.deletedAdded, b.deletedAdded);
  const deletedSet = new Set(deleted.map(String));
  const byId = new Map();
  for (const r of [...(a.addedRecipes || []), ...(b.addedRecipes || [])]) {
    if (!r || r.id == null) continue;
    const prev = byId.get(String(r.id));
    const t = r.updatedAt || r.createdAt || 0;
    if (!prev || t >= (prev.updatedAt || prev.createdAt || 0)) byId.set(String(r.id), r);
  }
  const checked = {};
  for (const src of [a.checked || {}, b.checked || {}]) {
    for (const [k, v] of Object.entries(src)) checked[k] = unionArr(checked[k] || [], v || []);
  }
  return {
    favorites: unionArr(a.favorites, b.favorites),
    checked,
    addedRecipes: [...byId.values()].filter(r => !deletedSet.has(String(r.id))),
    deletedAdded: deleted,
    updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0)
  };
}

function canonicalState(s) {
  const c = mergeStates(s, emptyState());
  c.favorites = [...c.favorites].map(String).sort();
  c.deletedAdded = [...c.deletedAdded].map(String).sort();
  c.addedRecipes = [...c.addedRecipes].sort((x, y) => String(x.id).localeCompare(String(y.id)));
  for (const k of Object.keys(c.checked)) c.checked[k] = [...c.checked[k]].sort((x, y) => x - y);
  return JSON.stringify(c);
}

function recipeMatches(recipe, words) {
  if (!words.length) return true;
  const hay = (recipe.title + " " + recipe.cat + " " + recipe.body).toLowerCase();
  return words.every(w => hay.includes(w));
}

/* ---------- IndexedDB ---------- */

const DB_NAME = "meirav-recipes-db";
let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("kv");
      db.createObjectStore("images");
      db.createObjectStore("addedPhotos");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
function idb(store, mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
const kvGet = k => idb("kv", "readonly", s => s.get(k));
const kvSet = (k, v) => idb("kv", "readwrite", s => s.put(v, k));
const imgPut = (path, blob) => idb("images", "readwrite", s => s.put(blob, path));
const imgGetAll = () => idb("images", "readonly", s => s.getAll()).then(async blobs => {
  const keys = await idb("images", "readonly", s => s.getAllKeys());
  const map = {};
  keys.forEach((k, i) => { map[k] = blobs[i]; });
  return map;
});
const photoPut = (key, blob) => idb("addedPhotos", "readwrite", s => s.put(blob, key));
const photoGet = key => idb("addedPhotos", "readonly", s => s.get(key));
const photoGetAll = () => idb("addedPhotos", "readonly", s => s.getAll()).then(async blobs => {
  const keys = await idb("addedPhotos", "readonly", s => s.getAllKeys());
  const map = {};
  keys.forEach((k, i) => { map[k] = blobs[i]; });
  return map;
});

/* ---------- app state ---------- */

let cookbook = null;          // {version, updated, categories, recipes}
let state = emptyState();
let imageUrls = {};           // seed image path -> object URL
let addedPhotoUrls = {};      // fileId/localId -> object URL
let activeFilter = "all";
let searchWords = [];
let currentRecipeId = null;
let editingId = null;
let accessToken = null;
let tokenClient = null;
let tokenWaiters = [];
let folderId = null;
let stateFileId = null;
let lastSyncAt = 0;
let pushTimer = null;
let syncing = false;

function allRecipes() {
  if (!cookbook) return [];
  const deleted = new Set((state.deletedAdded || []).map(String));
  const added = (state.addedRecipes || []).filter(r => !deleted.has(String(r.id)))
    .map(r => ({ ...r, partial: false, taste: false, image: null, added: true }));
  return [...cookbook.recipes, ...added];
}
function findRecipe(id) {
  return allRecipes().find(r => String(r.id) === String(id)) || null;
}
function isFav(id) { return (state.favorites || []).map(String).includes(String(id)); }

/* ---------- Google Identity Services ---------- */

function setSyncStatus(text, ok) {
  const el = document.getElementById("syncStatus");
  if (el) { el.textContent = text; el.classList.toggle("ok", !!ok); }
}
function statusOffline() {
  setSyncStatus(LOCAL_MODE ? "מצב מקומי · ללא סנכרון" : "עובד מקומית · בלי סנכרון", false);
}
function statusSynced() {
  const t = new Date();
  const hh = String(t.getHours()).padStart(2, "0"), mm = String(t.getMinutes()).padStart(2, "0");
  setSyncStatus("מסונכרן · " + hh + ":" + mm, true);
}
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function initGis() {
  if (LOCAL_MODE) return;
  const wait = setInterval(() => {
    if (window.google && google.accounts && google.accounts.oauth2) {
      clearInterval(wait);
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        callback: resp => {
          const waiters = tokenWaiters; tokenWaiters = [];
          if (resp && resp.access_token) {
            accessToken = resp.access_token;
            kvSet("everSignedIn", true).catch(() => {});
            updateAuthBtn();
            waiters.forEach(w => w.resolve(accessToken));
            syncAll().catch(() => statusOffline());
          } else {
            waiters.forEach(w => w.reject(new Error("no token")));
            statusOffline(); updateAuthBtn();
          }
        },
        error_callback: () => {
          const waiters = tokenWaiters; tokenWaiters = [];
          waiters.forEach(w => w.reject(new Error("auth error")));
          statusOffline(); updateAuthBtn();
        }
      });
      // Silent attempt only for someone who signed in before; first-time
      // visitors get no sign-in prompt at all.
      kvGet("everSignedIn").then(ever => {
        if (ever) requestToken(false).catch(() => {});
      }).catch(() => {});
    }
  }, 150);
  setTimeout(() => clearInterval(wait), 15000);
}

function requestToken(interactive) {
  if (!tokenClient) return Promise.reject(new Error("GIS not ready"));
  return new Promise((resolve, reject) => {
    tokenWaiters.push({ resolve, reject });
    try {
      tokenClient.requestAccessToken({ prompt: interactive ? "" : "" });
    } catch (e) { reject(e); }
  });
}

function updateAuthBtn() {
  const btn = document.getElementById("authBtn");
  if (LOCAL_MODE) { btn.hidden = true; return; }
  if (accessToken) { btn.textContent = "מחובר · יציאה"; btn.classList.add("signed"); }
  else { btn.textContent = "סנכרון עם גוגל"; btn.classList.remove("signed"); }
}

/* ---------- Drive API ---------- */

async function driveFetch(url, opts = {}, retry = true) {
  const headers = Object.assign({}, opts.headers || {}, { Authorization: "Bearer " + accessToken });
  const res = await fetch(url, Object.assign({}, opts, { headers }));
  if (res.status === 401 && retry && accessToken) {
    accessToken = null;
    await requestToken(false).catch(() => { throw new Error("unauthorized"); });
    return driveFetch(url, opts, false);
  }
  if (!res.ok) throw new Error("Drive " + res.status);
  return res;
}

async function driveList(q) {
  const url = DRIVE_API + "/files?q=" + encodeURIComponent(q) +
    "&fields=" + encodeURIComponent("files(id,name,modifiedTime,mimeType,parents)") + "&pageSize=100";
  const res = await driveFetch(url);
  const data = await res.json();
  return data.files || [];
}
async function driveMeta(id) {
  const res = await driveFetch(DRIVE_API + "/files/" + id + "?fields=" + encodeURIComponent("id,name,modifiedTime"));
  return res.json();
}
async function driveDownloadBlob(id) {
  const res = await driveFetch(DRIVE_API + "/files/" + id + "?alt=media");
  const buf = await res.arrayBuffer();
  return new Blob([buf], { type: res.headers.get("content-type") || "application/octet-stream" });
}
async function driveUploadMultipart(metadata, blob) {
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("file", blob);
  const res = await driveFetch(DRIVE_UPLOAD + "/files?uploadType=multipart&fields=id", { method: "POST", body: form });
  return res.json();
}
async function driveUpdateMedia(id, blob) {
  await driveFetch(DRIVE_UPLOAD + "/files/" + id + "?uploadType=media", { method: "PATCH", body: blob });
}
async function driveDelete(id) {
  await driveFetch(DRIVE_API + "/files/" + id, { method: "DELETE" }).catch(() => {});
}

async function ensureFolder() {
  if (folderId) return folderId;
  folderId = (await kvGet("folderId")) || null;
  if (folderId) return folderId;
  const files = await driveList("name='" + DRIVE_FOLDER_NAME + "' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  if (!files.length) throw new Error("folder not found");
  folderId = files[0].id;
  await kvSet("folderId", folderId);
  return folderId;
}

async function findInFolder(name) {
  const fid = await ensureFolder();
  const files = await driveList("name='" + name + "' and '" + fid + "' in parents and trashed=false");
  return files[0] || null;
}

async function findStateFile() {
  const fid = await ensureFolder().catch(() => null);
  const files = await driveList("name='" + STATE_FILE + "' and trashed=false");
  if (!files.length) return null;
  return files.find(f => fid && (f.parents || []).includes(fid)) || files[0];
}

async function createStateFile(initial) {
  const blob = new Blob([JSON.stringify(initial)], { type: "application/json" });
  const fid = await ensureFolder().catch(() => null);
  if (fid) {
    try {
      const r = await driveUploadMultipart({ name: STATE_FILE, parents: [fid] }, blob);
      return r.id;
    } catch (e) { /* fall back to root */ }
  }
  const r = await driveUploadMultipart({ name: STATE_FILE }, blob);
  return r.id;
}

/* ---------- cookbook + photos ---------- */

async function unzipPhotos(input) {
  if (!window.JSZip) throw new Error("JSZip not loaded");
  const buf = input instanceof ArrayBuffer ? input : await input.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const entries = Object.values(zip.files).filter(f => !f.dir);
  for (const f of entries) {
    const ab = await f.async("arraybuffer");
    const ext = f.name.split(".").pop().toLowerCase();
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    await imgPut(f.name, new Blob([ab], { type: mime }));
  }
  await refreshImageUrls();
}

async function refreshImageUrls() {
  const blobs = await imgGetAll();
  for (const [path, blob] of Object.entries(blobs)) {
    if (!imageUrls[path]) imageUrls[path] = URL.createObjectURL(blob);
  }
  const photos = await photoGetAll();
  for (const [key, blob] of Object.entries(photos)) {
    if (!addedPhotoUrls[key]) addedPhotoUrls[key] = URL.createObjectURL(blob);
  }
}

async function syncCookbookFile() {
  const cbFile = await findInFolder(COOKBOOK_FILE);
  if (!cbFile) throw new Error("cookbook.json not found");
  const storedCbTime = await kvGet("cookbookModifiedTime");
  if (!cookbook || cbFile.modifiedTime !== storedCbTime) {
    const blob = await driveDownloadBlob(cbFile.id);
    cookbook = JSON.parse(await blob.text());
    await kvSet("cookbook", cookbook);
    await kvSet("cookbookModifiedTime", cbFile.modifiedTime);
  }
}

async function syncPhotosFile() {
  const phFile = await findInFolder(PHOTOS_FILE);
  if (!phFile) return;
  const storedPhTime = await kvGet("photosModifiedTime");
  if (phFile.modifiedTime !== storedPhTime) {
    const blob = await driveDownloadBlob(phFile.id);
    await unzipPhotos(blob);
    await kvSet("photosModifiedTime", phFile.modifiedTime);
  }
}

async function loadLocalData() {
  // Production loads seeded photos on demand from the site (no bulk download,
  // minimal phone storage). Only the dev local mode still unzips photos.zip.
  if (!LOCAL_MODE) return;
  const blobs = await imgGetAll();
  if (!Object.keys(blobs).length) {
    const zipRes = await fetch("./data/photos.zip");
    await unzipPhotos(await zipRes.arrayBuffer());
  }
}

/* ---------- state sync ---------- */

async function saveStateLocal() {
  state.updatedAt = Date.now();
  await kvSet("state", state);
}

function schedulePush() {
  if (LOCAL_MODE || !accessToken) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushState().catch(() => statusOffline()); }, 1200);
}

async function uploadPendingPhotos() {
  let changed = false;
  for (const r of state.addedRecipes) {
    if (r.photoLocalId && !r.photoFileId) {
      const blob = await photoGet(r.photoLocalId);
      if (!blob) continue;
      const name = "recipe-photo-" + Date.now() + ".jpg";
      const fid = await ensureFolder().catch(() => null);
      let up = null;
      if (fid) { try { up = await driveUploadMultipart({ name, parents: [fid] }, blob); } catch (e) {} }
      if (!up) up = await driveUploadMultipart({ name }, blob);
      r.photoFileId = up.id;
      await photoPut(up.id, blob);
      addedPhotoUrls[up.id] = addedPhotoUrls[r.photoLocalId] || URL.createObjectURL(blob);
      r.photoLocalId = null;
      changed = true;
    }
  }
  return changed;
}

async function pushState() {
  if (!accessToken) return;
  if (!stateFileId) {
    const f = await findStateFile();
    stateFileId = f ? f.id : await createStateFile(state);
    await kvSet("stateFileId", stateFileId);
  }
  await uploadPendingPhotos();
  await kvSet("state", state);
  const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
  await driveUpdateMedia(stateFileId, blob);
  lastSyncAt = Date.now();
  statusSynced();
}

async function pullAndMergeState() {
  let f = await findStateFile();
  if (!f) {
    stateFileId = await createStateFile(state);
    await kvSet("stateFileId", stateFileId);
    return;
  }
  stateFileId = f.id;
  await kvSet("stateFileId", stateFileId);
  const blob = await driveDownloadBlob(f.id);
  let remote = emptyState();
  try { remote = JSON.parse(await blob.text()); } catch (e) {}
  const merged = mergeStates(state, remote);
  state = merged;
  await kvSet("state", state);
  if (canonicalState(merged) !== canonicalState(remote)) {
    await uploadPendingPhotos();
    await kvSet("state", state);
    await driveUpdateMedia(stateFileId, new Blob([JSON.stringify(state)], { type: "application/json" }));
  }
}

async function syncAll() {
  if (LOCAL_MODE) { statusOffline(); return; }
  if (!accessToken || syncing) return;
  syncing = true;
  setSyncStatus("מסנכרן…", false);
  try {
    await syncCookbookFile();
    renderAll();
    await pullAndMergeState();
    await refreshImageUrls();
    renderAll();
    lastSyncAt = Date.now();
    statusSynced();
    // Seeded photos load on demand from the site (recipeImageUrl); never bulk
    // download photos.zip to the phone. Meirav chose light storage over
    // offline use on 2026-12-20, so sign-in sync must not add ~19MB.
  } catch (e) {
    statusOffline();
    throw e;
  } finally {
    syncing = false;
  }
}

/* Downscale an image File to max 1200px JPEG blob. */
function downscalePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1200;
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("canvas")), "image/jpeg", 0.85);
    };
    img.onerror = reject;
    img.src = url;
  });
}

async function recipeImageUrl(recipe) {
  if (recipe.added) {
    const key = recipe.photoFileId || recipe.photoLocalId;
    if (!key) return null;
    if (addedPhotoUrls[key]) return addedPhotoUrls[key];
    const blob = await photoGet(key);
    if (blob) { addedPhotoUrls[key] = URL.createObjectURL(blob); return addedPhotoUrls[key]; }
    if (recipe.photoFileId && accessToken) {
      try {
        const b = await driveDownloadBlob(recipe.photoFileId);
        await photoPut(recipe.photoFileId, b);
        addedPhotoUrls[key] = URL.createObjectURL(b);
        return addedPhotoUrls[key];
      } catch (e) { return null; }
    }
    return null;
  }
  // Seeded photos load on demand from the site; nothing bulk-downloads to the phone.
  return recipe.image ? (imageUrls[recipe.image] || "./" + encodeURI(recipe.image)) : null;
}

/* ---------- UI ---------- */

const $ = id => document.getElementById(id);

function filteredRecipes() {
  let list = allRecipes();
  if (activeFilter === "fav") list = list.filter(r => isFav(r.id));
  else if (activeFilter === "taste") list = list.filter(r => r.taste);
  else if (activeFilter !== "all") list = list.filter(r => r.cat === activeFilter);
  if (searchWords.length) list = list.filter(r => recipeMatches(r, searchWords));
  const catOrder = cookbook ? cookbook.categories : [];
  return list.sort((a, b) => {
    const ca = catOrder.indexOf(a.cat), cb = catOrder.indexOf(b.cat);
    if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
    return displayTitle(a.title).localeCompare(displayTitle(b.title), "he");
  });
}

function renderChips() {
  const all = allRecipes();
  const counts = {};
  all.forEach(r => { counts[r.cat] = (counts[r.cat] || 0) + 1; });
  const favCount = all.filter(r => isFav(r.id)).length;
  const tasteCount = all.filter(r => r.taste).length;
  const cats = cookbook ? cookbook.categories : [];
  const extraCats = Object.keys(counts).filter(c => !cats.includes(c));
  const chips = [
    { key: "all", label: "הכל", n: all.length },
    { key: "fav", label: "מועדפים", n: favCount },
    { key: "taste", label: "לפי הטעם", n: tasteCount },
    ...[...cats, ...extraCats].map(c => ({ key: c, label: c, n: counts[c] || 0 }))
  ];
  $("chips").innerHTML = chips.map(c =>
    `<button type="button" class="chip${activeFilter === c.key ? " active" : ""}" data-filter="${escapeHtml(c.key)}">${escapeHtml(c.label)} <span class="n">${c.n}</span></button>`
  ).join("");
}

function thumbHtml(recipe) {
  const url = recipe.added
    ? (addedPhotoUrls[recipe.photoFileId || recipe.photoLocalId] || null)
    : (recipe.image ? (imageUrls[recipe.image] || "./" + encodeURI(recipe.image)) : null);
  if (url) return `<img class="thumb" src="${url}" alt="" loading="lazy">`;
  return `<div class="thumb-placeholder">🍲</div>`;
}

function renderList() {
  const list = filteredRecipes();
  $("listMeta").textContent = list.length ? list.length + " מתכונים" : "";
  $("emptyMsg").hidden = list.length > 0;
  $("recipeList").innerHTML = list.map(r => `
    <li class="recipe-item" data-id="${escapeHtml(String(r.id))}">
      ${thumbHtml(r)}
      <div class="item-main">
        <div class="item-title">${escapeHtml(displayTitle(r.title))}${r.taste ? '<span class="badge">לפי הטעם</span>' : ""}</div>
        <div class="item-sub">${escapeHtml(r.cat)}</div>
      </div>
      <button type="button" class="star-btn${isFav(r.id) ? " on" : ""}" data-star="${escapeHtml(String(r.id))}" aria-label="מועדף">${isFav(r.id) ? "★" : "☆"}</button>
    </li>`).join("");
}

function renderAll() { renderChips(); renderList(); }

async function openRecipe(id, pushHistory = true) {
  const r = findRecipe(id);
  if (!r) return;
  currentRecipeId = String(r.id);
  $("recipeTitle").textContent = displayTitle(r.title);
  $("recipeBadges").innerHTML =
    `<span class="badge">${escapeHtml(r.cat)}</span>` +
    (r.taste ? `<span class="badge">לפי הטעם</span>` : "") +
    (r.added ? `<span class="badge">נוסף על ידי</span>` : "");
  const checked = new Set((state.checked[currentRecipeId] || []).map(Number));
  $("recipeBody").innerHTML = renderBodyHtml(r.body, checked);
  $("favBtn").textContent = isFav(r.id) ? "★" : "☆";
  $("favBtn").classList.toggle("on", isFav(r.id));
  $("editBtn").hidden = !r.added;
  $("deleteBtn").hidden = !r.added;
  const photo = $("recipePhoto");
  photo.hidden = true; photo.removeAttribute("src");
  $("recipeView").hidden = false;
  $("recipeView").querySelector(".overlay-scroll").scrollTop = 0;
  if (pushHistory) history.pushState({ view: "recipe" }, "");
  const url = await recipeImageUrl(r);
  if (url && currentRecipeId === String(r.id)) { photo.src = url; photo.hidden = false; }
}

function closeRecipe() {
  $("recipeView").hidden = true;
  currentRecipeId = null;
  renderList();
}

async function toggleFav(id) {
  const sid = String(id);
  const favs = (state.favorites || []).map(String);
  state.favorites = favs.includes(sid) ? favs.filter(f => f !== sid) : [...favs, sid];
  await saveStateLocal();
  schedulePush();
  renderAll();
  if (currentRecipeId === sid) {
    $("favBtn").textContent = isFav(sid) ? "★" : "☆";
    $("favBtn").classList.toggle("on", isFav(sid));
  }
}

async function toggleLine(lineIdx) {
  if (!currentRecipeId) return;
  const arr = new Set((state.checked[currentRecipeId] || []).map(Number));
  if (arr.has(lineIdx)) arr.delete(lineIdx); else arr.add(lineIdx);
  state.checked[currentRecipeId] = [...arr];
  await saveStateLocal();
  schedulePush();
  const row = $("recipeBody").querySelector(`[data-line="${lineIdx}"]`);
  if (row) {
    row.classList.toggle("done", arr.has(lineIdx));
    row.setAttribute("aria-checked", arr.has(lineIdx) ? "true" : "false");
  }
}

/* ---------- add / edit form ---------- */

function fillCatSelect(selected) {
  const cats = cookbook ? cookbook.categories : [];
  $("fCat").innerHTML = cats.map(c =>
    `<option value="${escapeHtml(c)}"${c === selected ? " selected" : ""}>${escapeHtml(c)}</option>`).join("") +
    `<option value="__free"${selected && !cats.includes(selected) ? " selected" : ""}>אחר (טקסט חופשי)</option>`;
  $("fCatFreeWrap").hidden = $("fCat").value !== "__free";
  if (selected && !cats.includes(selected)) $("fCatFree").value = selected;
}

function openForm(recipe) {
  editingId = recipe ? String(recipe.id) : null;
  $("formTitle").textContent = recipe ? "עריכת מתכון" : "מתכון חדש";
  $("fTitle").value = recipe ? displayTitle(recipe.title) : "";
  fillCatSelect(recipe ? recipe.cat : (cookbook ? cookbook.categories[0] : ""));
  const texts = recipe
    ? (recipe.ingText != null ? { ingText: recipe.ingText, stepsText: recipe.stepsText || "" } : parseBodyToTexts(recipe.body))
    : { ingText: "", stepsText: "" };
  $("fIng").value = texts.ingText;
  $("fSteps").value = texts.stepsText;
  $("fPhoto").value = "";
  const prev = $("fPhotoPreview");
  prev.hidden = true; prev.removeAttribute("src");
  if (recipe) {
    recipeImageUrl(recipe).then(url => { if (url) { prev.src = url; prev.hidden = false; } });
  }
  $("formView").hidden = false;
  history.pushState({ view: "form" }, "");
}

function closeForm() {
  $("formView").hidden = true;
  editingId = null;
}

async function submitForm(e) {
  e.preventDefault();
  const title = $("fTitle").value.trim();
  if (!title) { toast("צריך שם למתכון"); return; }
  const cat = $("fCat").value === "__free" ? ($("fCatFree").value.trim() || "אחר") : $("fCat").value;
  const ingText = $("fIng").value, stepsText = $("fSteps").value;
  const body = composeBody(ingText, stepsText);
  const photoFile = $("fPhoto").files[0] || null;
  let photoBlob = null;
  if (photoFile) {
    try { photoBlob = await downscalePhoto(photoFile); }
    catch (err) { toast("לא הצלחתי לקרוא את התמונה"); return; }
  }
  const now = Date.now();
  if (editingId) {
    const r = state.addedRecipes.find(x => String(x.id) === editingId);
    if (!r) { closeForm(); return; }
    r.title = title; r.cat = cat; r.body = body;
    r.ingText = ingText; r.stepsText = stepsText; r.updatedAt = now;
    if (photoBlob) {
      if (r.photoFileId && accessToken) driveDelete(r.photoFileId);
      r.photoFileId = null;
      r.photoLocalId = "local-" + now;
      await photoPut(r.photoLocalId, photoBlob);
      addedPhotoUrls[r.photoLocalId] = URL.createObjectURL(photoBlob);
    }
    await saveStateLocal(); schedulePush();
    const eid = editingId;
    closeForm();
    toast("המתכון עודכן");
    if (currentRecipeId === eid) openRecipe(eid, false);
    renderAll();
  } else {
    const r = {
      id: "u" + now, title, cat, body, ingText, stepsText,
      photoFileId: null, photoLocalId: null, createdAt: now, updatedAt: now
    };
    if (photoBlob) {
      r.photoLocalId = "local-" + now;
      await photoPut(r.photoLocalId, photoBlob);
      addedPhotoUrls[r.photoLocalId] = URL.createObjectURL(photoBlob);
    }
    state.addedRecipes.push(r);
    await saveStateLocal(); schedulePush();
    closeForm();
    activeFilter = cat; searchWords = []; $("searchInput").value = "";
    renderAll();
    toast("המתכון נוסף");
  }
}

async function deleteCurrentRecipe() {
  const r = findRecipe(currentRecipeId);
  if (!r || !r.added) return;
  if (!confirm("למחוק את המתכון \"" + displayTitle(r.title) + "\"?")) return;
  if (r.photoFileId && accessToken) driveDelete(r.photoFileId);
  state.deletedAdded = unionArr(state.deletedAdded, [String(r.id)]);
  state.addedRecipes = state.addedRecipes.filter(x => String(x.id) !== String(r.id));
  state.favorites = (state.favorites || []).filter(f => String(f) !== String(r.id));
  delete state.checked[String(r.id)];
  await saveStateLocal(); schedulePush();
  closeRecipe();
  renderAll();
  toast("המתכון נמחק");
}

/* ---------- share / copy ---------- */

function shareCurrent() {
  const r = findRecipe(currentRecipeId);
  if (!r) return;
  window.open("https://wa.me/?text=" + encodeURIComponent(shareText(r)), "_blank");
}

async function copyCurrent() {
  const r = findRecipe(currentRecipeId);
  if (!r) return;
  const text = shareText(r).replace(/\*/g, "");
  try {
    await navigator.clipboard.writeText(text);
    toast("המתכון הועתק");
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("המתכון הועתק"); }
    catch (e2) { toast("ההעתקה לא הצליחה"); }
    ta.remove();
  }
}

/* ---------- events + init ---------- */

function bindEvents() {
  $("authBtn").addEventListener("click", () => {
    if (accessToken) {
      google.accounts.oauth2.revoke(accessToken, () => {});
      accessToken = null;
      kvSet("everSignedIn", false).catch(() => {});
      updateAuthBtn(); statusOffline();
    } else {
      requestToken(true).catch(() => toast("ההתחברות לא הצליחה"));
    }
  });

  let searchTimer = null;
  $("searchInput").addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchWords = e.target.value.toLowerCase().split(/\s+/).filter(Boolean);
      renderList();
    }, 120);
  });

  $("chips").addEventListener("click", e => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    activeFilter = chip.dataset.filter;
    renderAll();
  });

  $("recipeList").addEventListener("click", e => {
    const star = e.target.closest("[data-star]");
    if (star) { toggleFav(star.dataset.star); return; }
    const item = e.target.closest("[data-id]");
    if (item) openRecipe(item.dataset.id);
  });

  $("randomBtn").addEventListener("click", () => {
    const list = filteredRecipes();
    if (!list.length) { toast("אין מתכונים לבחירה"); return; }
    openRecipe(list[Math.floor(Math.random() * list.length)].id);
  });

  $("addBtn").addEventListener("click", () => openForm(null));
  $("backBtn").addEventListener("click", () => history.back());
  $("formBackBtn").addEventListener("click", () => history.back());
  window.addEventListener("popstate", () => {
    if (!$("formView").hidden) closeForm();
    else if (!$("recipeView").hidden) closeRecipe();
  });

  $("favBtn").addEventListener("click", () => { if (currentRecipeId) toggleFav(currentRecipeId); });
  $("recipeBody").addEventListener("click", e => {
    const row = e.target.closest("[data-line]");
    if (row) toggleLine(Number(row.dataset.line));
  });
  $("shareBtn").addEventListener("click", shareCurrent);
  $("copyBtn").addEventListener("click", copyCurrent);
  $("resetMarksBtn").addEventListener("click", async () => {
    if (!currentRecipeId) return;
    state.checked[currentRecipeId] = [];
    await saveStateLocal(); schedulePush();
    const r = findRecipe(currentRecipeId);
    if (r) $("recipeBody").innerHTML = renderBodyHtml(r.body, new Set());
    toast("הסימונים אופסו");
  });
  $("editBtn").addEventListener("click", () => {
    const r = findRecipe(currentRecipeId);
    if (r && r.added) openForm(r);
  });
  $("deleteBtn").addEventListener("click", deleteCurrentRecipe);

  $("fCat").addEventListener("change", e => { $("fCatFreeWrap").hidden = e.target.value !== "__free"; });
  $("fPhoto").addEventListener("change", e => {
    const f = e.target.files[0];
    const prev = $("fPhotoPreview");
    if (f) { prev.src = URL.createObjectURL(f); prev.hidden = false; }
    else prev.hidden = true;
  });
  $("recipeForm").addEventListener("submit", submitForm);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && accessToken && Date.now() - lastSyncAt > 60000) {
      syncAll().catch(() => {});
    }
  });
  window.addEventListener("online", () => { if (accessToken) syncAll().catch(() => {}); });
}

async function init() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  bindEvents();
  updateAuthBtn();

  cookbook = (await kvGet("cookbook")) || null;
  state = Object.assign(emptyState(), (await kvGet("state")) || {});
  stateFileId = (await kvGet("stateFileId")) || null;
  folderId = (await kvGet("folderId")) || null;
  await refreshImageUrls();
  if (cookbook) renderAll();

  if (LOCAL_MODE) {
    try {
      const res = await fetch("./data/cookbook.json");
      cookbook = await res.json();
      await kvSet("cookbook", cookbook);
    } catch (e) { /* keep cached copy */ }
    await refreshImageUrls().catch(() => {});
    if (cookbook) renderAll();
    statusOffline();
    loadLocalData()
      .then(() => refreshImageUrls())
      .then(() => { if (cookbook) renderAll(); })
      .catch(() => { /* photos are best-effort */ });
    return;
  }

  // Bundled-first: the app works fully without sign-in. Google sign-in is
  // optional and only adds Drive sync on top.
  try {
    const res = await fetch("./data/cookbook.json");
    const bundled = await res.json();
    if (!cookbook || (bundled.version || 0) >= (cookbook.version || 0)) {
      cookbook = bundled;
      await kvSet("cookbook", cookbook);
    }
  } catch (e) { /* offline: keep the cached copy */ }
  await refreshImageUrls().catch(() => {});
  if (cookbook) renderAll();
  statusOffline();
  loadLocalData()
    .then(() => refreshImageUrls())
    .then(() => { if (cookbook) renderAll(); })
    .catch(() => { /* photos are best-effort */ });
  initGis();
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => { init().catch(() => statusOffline()); });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    displayTitle, classifyLine, renderBodyHtml, cleanBodyForShare, shareText,
    composeBody, parseBodyToTexts, mergeStates, canonicalState, recipeMatches, emptyState
  };
}
