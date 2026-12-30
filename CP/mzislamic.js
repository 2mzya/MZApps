import { getApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getFirestore, doc, getDoc, updateDoc, deleteDoc, deleteField, collection, getDocs, FieldPath }
  from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const API = "https://api.github.com/repos/2mzya/MZApps";
const DATA = "MZIslamic/data/";
const TOKEN_KEY = "mzapps_cp_github";
const KINDS = { stories: "Stories", sunan: "Sunnah", culture: "Learn" };
const STATES = { new: "New", progress: "In progress", done: "Done" };

const root = document.getElementById("islamic-only");
let token = "";
try { token = localStorage.getItem(TOKEN_KEY) || ""; } catch (_) {}
let index = null, live = null, archive = null, riwayat = null, tafsir = null, quranSource = null, archiveEdit = null, kind = "stories", open = null, editing = null, messages = null, busy = false, built = false;
const boxes = {};

function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n[k] = v;
    else if (v != null) n.setAttribute(k, v);
  });
  n.append(...kids.filter(k => k != null && k !== false));
  return n;
}
const btn = (label, onclick, cls) => el("button", { type: "button", class: "btn-sm " + (cls || ""), onclick }, label);
const primary = (label, onclick) => el("button", { type: "button", class: "btn-save", onclick }, label);
function field(label, value, rows, dir) {
  const input = el(rows ? "textarea" : "input", { rows: rows || null, dir: dir || "rtl" });
  input.style.direction = dir || "rtl";
  input.value = value || "";
  return { input, box: el("div", { class: "form-field" }, el("label", {}, label), input) };
}

function status(msg, type) {
  const bar = document.getElementById("status-bar");
  bar.textContent = msg;
  bar.className = "status-bar " + type;
  clearTimeout(bar._t);
  bar._t = setTimeout(() => { bar.className = "status-bar"; }, 6000);
}

async function gh(path, opts = {}) {
  const headers = { Accept: opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" };
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(API + path, { method: opts.method || "GET", headers, cache: "no-store", body: opts.body && JSON.stringify(opts.body) });
  if (!res.ok) {
    if (res.status === 401) throw new Error("The GitHub token is wrong or expired.");
    if (res.status === 403 || res.status === 404) throw new Error("The GitHub token cannot write to MZApps (" + res.status + ").");
    if (res.status === 422) throw new Error("The site changed while saving. Try again.");
    throw new Error("GitHub " + res.status);
  }
  return res.json();
}

const gatePath = id => id.replace("-", "/") + ".json";
const gateFiles = (id, content) => ({ [gatePath(id)]: content });
const HARAMAIN_LIVE = "haramain/live.json";
const HARAMAIN_ARCHIVE = "haramain/archive.json";
const MANASIK = "journey/manasik.json";
const RIWAYAT = "quran/riwayat/index.json";
const TAFSIR = "quran/tafsir/index.json";
const QURAN_SOURCE = "quran/source.json";
const readFile = (name, ref) => gh("/contents/" + DATA + name + "?ref=" + (ref || "main"), { raw: true });

async function sha(text) {
  const h = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

async function withManifest(ref, files) {
  const manifest = await readFile("manifest.json", ref);
  for (const [name, content] of Object.entries(files)) {
    if (name === "manifest.json" || name === "index.json") continue;
    if (content === null) delete manifest[name];
    else manifest[name] = await sha(content);
  }
  const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
  return Object.assign({}, files, { "manifest.json": JSON.stringify(sorted) });
}

async function commit(message, build) {
  if (!token) throw new Error("Add the GitHub token first (Publish key tab).");
  const head = (await gh("/git/ref/heads/main")).object.sha;
  const base = (await gh("/git/commits/" + head)).tree.sha;
  const files = await build(head);
  const tree = Object.entries(files).map(([name, content]) =>
    Object.assign({ path: DATA + name, mode: "100644", type: "blob" }, content === null ? { sha: null } : { content }));
  const t = await gh("/git/trees", { method: "POST", body: { base_tree: base, tree } });
  const c = await gh("/git/commits", { method: "POST", body: { message, tree: t.sha, parents: [head] } });
  await gh("/git/refs/heads/main", { method: "PATCH", body: { sha: c.sha } });
}

async function guard(fn, okMsg) {
  if (busy) return;
  busy = true;
  root.querySelectorAll("button").forEach(b => { b.disabled = true; });
  status("Working…", "success");
  try { await fn(); status(okMsg, "success"); }
  catch (e) { status("Failed: " + (e.message || e), "error"); }
  busy = false;
  root.querySelectorAll("button").forEach(b => { b.disabled = false; });
}

const PUBLISHED = "Saved. It appears on the site within a minute or two.";

function saveIndex(message, change) {
  return guard(async () => {
    let next;
    await commit(message, async ref => {
      next = await readFile("index.json", ref);
      const extra = (await change(next, ref)) || {};
      return withManifest(ref, Object.assign(extra, { "index.json": JSON.stringify(next) }));
    });
    index = next;
    renderLibrary();
  }, PUBLISHED);
}

function findGate(idx, id) {
  const g = idx[kind].find(x => x.id === id);
  if (!g) throw new Error("This gate no longer exists. Reload the page.");
  return g;
}

function toRows(g, entries) {
  return g.t.map((title, i) => ({ t: title, te: (g.te || [])[i] || "", h: (g.h || {})[i] || "", he: (g.he || {})[(g.h || {})[i]] || "", body: entries[i] }));
}

async function writeRows(g, rows) {
  g.t = rows.map(r => r.t);
  g.te = rows.map(r => r.te);
  g.h = {};
  g.he = {};
  rows.forEach((r, i) => { if (r.h) { g.h[i] = r.h; if (r.he) g.he[r.h] = r.he; } });
  const text = JSON.stringify(rows.map(r => r.body));
  g.v = await sha(text);
  return gateFiles(g.id, text);
}

function changeTopics(id, message, change) {
  return saveIndex(message, async (idx, ref) => {
    const g = findGate(idx, id);
    const rows = toRows(g, await readFile(gatePath(id), ref));
    change(rows);
    const files = await writeRows(g, rows);
    open = { id, rows };
    editing = null;
    return files;
  });
}

async function showGate(id) {
  if (open && open.id === id) { open = editing = null; return renderLibrary(); }
  await guard(async () => {
    const entries = await readFile(gatePath(id));
    open = { id, rows: toRows(findGate(index, id), entries) };
    editing = null;
    renderLibrary();
  }, "Loaded.");
}

function topicForm(g) {
  const isNew = editing === -1;
  const r = isNew ? { t: "", te: "", h: "", he: "", body: { l: "", r: "", u: [] } } : open.rows[editing];
  const original = r.t;
  const t = field("Topic title (Arabic)", r.t), te = field("Title (English)", r.te, 0, "ltr");
  const h = field("Subheading before this topic (optional)", r.h), he = field("Subheading (English)", r.he, 0, "ltr");
  const l = field("Arabic text (start a section with a line: § Title)", r.body.l, 12);
  const e = field("English text (optional)", r.body.e, 8, "ltr");
  const ref = field("Sources (Arabic)", r.body.r, 2), re = field("Sources (English)", r.body.re, 2, "ltr");
  const links = field("Links (one per line: name | url)", (r.body.u || []).map(u => u.n + " | " + u.u).join("\n"), 3);

  const save = () => {
    const title = t.input.value.trim(), text = l.input.value.trim();
    if (!title || !text) return status("The Arabic title and text are required.", "error");
    const u = links.input.value.split("\n").map(x => x.trim()).filter(Boolean).map(x => {
      const i = x.lastIndexOf("|");
      return { n: x.slice(0, i).trim(), u: x.slice(i + 1).trim() };
    });
    if (u.some(x => !x.n || !/^https?:\/\//.test(x.u))) return status("Link format: name | https://…", "error");
    const body = { l: text, r: ref.input.value.trim(), u };
    if (e.input.value.trim()) body.e = e.input.value.trim();
    if (re.input.value.trim()) body.re = re.input.value.trim();
    const row = { t: title, te: te.input.value.trim(), h: h.input.value.trim(), he: he.input.value.trim(), body };
    changeTopics(g.id, "CP: " + title, rows => {
      if (rows.some(x => x.t === title && x.t !== original)) throw new Error("A topic with this title already exists.");
      if (isNew) return rows.push(row);
      const i = rows.findIndex(x => x.t === original);
      if (i < 0) throw new Error("This topic no longer exists.");
      rows[i] = row;
    });
  };
  return el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" }, t.box, te.box, h.box, he.box, l.box, e.box, ref.box, re.box, links.box,
    primary("Save topic", save), btn("Cancel", () => { editing = null; renderLibrary(); })));
}

function topicList(g) {
  const out = [];
  open.rows.forEach((r, i) => {
    out.push(el("div", { class: "item", style: "padding-inline-start:24px" }, el("div", { class: "item-main" }, (r.h ? "[" + r.h + "]\n" : "") + r.t),
      btn("Edit", () => { editing = i; renderLibrary(); }),
      btn("Delete", () => {
        if (!confirm("Delete the topic \"" + r.t + "\"?")) return;
        changeTopics(g.id, "CP: delete " + r.t, rows => {
          const j = rows.findIndex(x => x.t === r.t);
          if (j < 0) return;
          const gone = rows.splice(j, 1)[0];
          if (gone.h && rows[j] && !rows[j].h) { rows[j].h = gone.h; rows[j].he = gone.he; }
        });
      }, "danger")));
    if (editing === i) out.push(topicForm(g));
  });
  out.push(editing === -1 ? topicForm(g) : el("div", { class: "item" }, btn("+ Add topic", () => { editing = -1; renderLibrary(); })));
  return out;
}

function renderLibrary() {
  const box = boxes.library;
  if (!index) return box.replaceChildren(el("div", {}, "Loading…"));
  const tabs = el("div", { class: "app-tabs" }, ...Object.entries(KINDS).map(([k, name]) =>
    el("button", { type: "button", class: "app-tab" + (k === kind ? " active" : ""), onclick: () => { kind = k; open = editing = null; renderLibrary(); } }, name)));

  const gates = [];
  index[kind].forEach((g, i) => {
    const move = d => saveIndex("CP: reorder " + g.a, idx => {
      const list = idx[kind], at = list.findIndex(x => x.id === g.id), to = at + d;
      if (at >= 0 && to >= 0 && to < list.length) list.splice(to, 0, list.splice(at, 1)[0]);
    });
    gates.push(el("div", { class: "item" + (g.hidden ? " dim" : "") },
      el("div", { class: "item-main" }, g.a + " (" + g.t.length + ")" + (g.hidden ? " — hidden" : "")),
      i > 0 && btn("▲", () => move(-1)),
      i < index[kind].length - 1 && btn("▼", () => move(1)),
      btn(open && open.id === g.id ? "Close" : "Topics", () => showGate(g.id)),
      btn("Edit", () => {
        const a = prompt("Gate name (Arabic)", g.a);
        if (!a || !a.trim()) return;
        const en = prompt("Gate name (English)", g.en || "");
        if (en === null) return;
        saveIndex("CP: rename " + g.a, idx => { const x = findGate(idx, g.id); x.a = a.trim(); x.en = en.trim(); });
      }),
      btn(g.hidden ? "Show" : "Hide", () => saveIndex("CP: visibility " + g.a, idx => { findGate(idx, g.id).hidden = !g.hidden; })),
      btn("Delete", () => {
        if (!confirm("Delete the gate \"" + g.a + "\" and all its topics (" + g.t.length + ")?")) return;
        saveIndex("CP: delete " + g.a, idx => {
          idx[kind] = idx[kind].filter(x => x.id !== g.id);
          if (open && open.id === g.id) open = editing = null;
          return gateFiles(g.id, null);
        });
      }, "danger")));
    if (open && open.id === g.id) gates.push(...topicList(g));
  });

  const name = field("New gate name (Arabic)", ""), nameEn = field("English name (optional)", "", 0, "ltr");
  const add = () => {
    const a = name.input.value.trim();
    if (!a) return status("Enter the gate name.", "error");
    saveIndex("CP: add " + a, async idx => {
      if (idx[kind].some(x => x.a === a)) throw new Error("A gate with this name already exists.");
      const g = { id: kind + "-" + Date.now().toString(36), a, en: nameEn.input.value.trim(), hidden: true };
      const files = await writeRows(g, []);
      idx[kind].push(g);
      return files;
    });
  };
  box.replaceChildren(tabs, ...gates, el("div", { class: "divider" }), name.box, nameEn.box, primary("Add gate (starts hidden)", add));
}

function renderLive() {
  const box = boxes.live;
  if (!live) return box.replaceChildren(el("div", {}, "Loading…"));
  const rows = live.map(s => streamRow(s));
  const list = el("div", {}, ...rows.map(r => r.node));
  function streamRow(s) {
    const title = field("Title (Arabic)", s.title);
    const titleEn = field("Title (English)", s.title_en, 0, "ltr");
    const place = choice("Place", s.place || "other", ["makkah", "madinah", "other"]);
    const url = field("Link", s.url, 0, "ltr");
    const show = el("input", { type: "checkbox", style: "width:auto" });
    show.checked = !s.hidden;
    const row = { s, title, titleEn, place, url, show };
    row.node = el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" }, title.box, titleEn.box, place.box, url.box,
      el("label", { style: "display:flex;gap:8px;margin-bottom:8px" }, show, "Visible in the app"),
      btn("Delete stream", () => { if (confirm("Delete this stream?")) { rows.splice(rows.indexOf(row), 1); row.node.remove(); } }, "danger")));
    return row;
  }
  const addStream = () => { const r = streamRow({}); rows.push(r); list.append(r.node); };
  const save = () => {
    const next = rows.map(r => Object.assign({}, r.s, { id: r.s.id || "stream-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), place: r.place.input.value, title: r.title.input.value.trim(), title_en: r.titleEn.input.value.trim(), url: r.url.input.value.trim(), hidden: !r.show.checked }));
    if (next.some(s => !s.title || !/^https:\/\//.test(s.url))) return status("Every stream needs an Arabic title and an https:// link.", "error");
    if (new Set(next.map(s => s.id)).size !== next.length || new Set(next.map(s => s.url)).size !== next.length) return status("Stream ids and links must be unique.", "error");
    guard(async () => {
      await commit("CP: Haramain live streams", async ref => {
        const text = JSON.stringify(next);
        const nextIndex = await readFile("index.json", ref);
        nextIndex.live = await sha(text);
        index = nextIndex;
        return withManifest(ref, { [HARAMAIN_LIVE]: text, "index.json": JSON.stringify(nextIndex) });
      });
      live = next;
      renderLive();
    }, PUBLISHED);
  };
  box.replaceChildren(list, btn("+ Add stream", addStream), primary("Save live streams", save));
}

const fs = () => getFirestore(getApp());
const feedbackRef = () => doc(fs(), "MZIslamic", "feedback");

async function loadFeedback() {
  try {
    const [main, old] = await Promise.all([getDoc(feedbackRef()), getDocs(collection(fs(), "MZIslamic", "feedback", "items"))]);
    const data = main.exists() ? main.data() : {};
    messages = Object.entries(data).filter(([, m]) => m && typeof m === "object" && typeof m.message === "string").map(([id, m]) => ({ id, m }))
      .concat(old.docs.map(d => ({ id: d.id, m: d.data(), ref: d.ref })));
    const at = x => (x.m.createdAt && x.m.createdAt.toMillis) ? x.m.createdAt.toMillis() : 0;
    messages.sort((a, b) => at(b) - at(a));
    renderFeedback();
  } catch (e) {
    boxes.feedback.replaceChildren(el("div", {}, "Could not load messages: " + (e.code === "permission-denied" ? "Firestore rules block reading." : e.message)), btn("Retry", loadFeedback));
  }
}

function renderFeedback() {
  const rows = messages.map(x => {
    const m = x.m, state = STATES[m.status] ? m.status : "new";
    const set = s => guard(async () => {
      if (x.ref) await updateDoc(x.ref, { status: s });
      else await updateDoc(feedbackRef(), new FieldPath(x.id, "status"), s);
      m.status = s;
      renderFeedback();
    }, "Status updated.");
    const remove = () => {
      if (!confirm("Delete this message permanently?")) return;
      guard(async () => {
        if (x.ref) await deleteDoc(x.ref);
        else await updateDoc(feedbackRef(), new FieldPath(x.id), deleteField());
        messages = messages.filter(y => y !== x);
        renderFeedback();
      }, "Deleted.");
    };
    const when = m.createdAt && m.createdAt.toDate ? m.createdAt.toDate().toLocaleString("en-GB") : "";
    const meta = [m.type === "complaint" ? "Complaint" : "Suggestion", STATES[state], when, m.version, m.contact].filter(Boolean).join(" • ");
    return el("div", { class: "item" }, el("div", { class: "item-main", dir: "auto" }, el("div", { class: "card-desc" }, meta), String(m.message)),
      state !== "progress" && btn("In progress", () => set("progress")),
      state !== "done" && btn("Done", () => set("done")),
      window.cpRole !== "support" && btn("Delete", remove, "danger"));
  });
  boxes.feedback.replaceChildren(btn("Refresh", loadFeedback), ...(rows.length ? rows : [el("div", { class: "item" }, "No messages.")]));
}

const MEDIA = ["video", "audio"];
const GROUPS = { types: "Classifications", places: "Places" };
const LISTS = { items: "Items" };

function saveArchive(message, change) {
  return guard(async () => {
    let next, nextIndex;
    await commit(message, async ref => {
      [next, nextIndex] = await Promise.all([readFile(HARAMAIN_ARCHIVE, ref), readFile("index.json", ref)]);
      change(next);
      const text = JSON.stringify(next);
      nextIndex.archive = await sha(text);
      return withManifest(ref, { [HARAMAIN_ARCHIVE]: text, "index.json": JSON.stringify(nextIndex) });
    });
    archive = next;
    index = nextIndex;
    archiveEdit = null;
    renderArchive();
    renderLibrary();
  }, PUBLISHED);
}

function choice(label, value, options) {
  const values = value && !options.includes(value) ? [value, ...options] : options;
  const input = el("select", {}, ...values.map(o => el("option", { value: o }, o)));
  input.value = value || options[0];
  return { input, box: el("div", { class: "form-field" }, el("label", {}, label), input) };
}

function archiveForm(list, entry) {
  const x = entry || {};
  const f = { title: field("Title (Arabic)", x.title), title_en: field("Title (English)", x.title_en, 0, "ltr") };
  if (list === "items") Object.assign(f, { type: choice("Classification", x.type, archive.types.map(t => t.ar)), media: choice("File type", x.media || "video", MEDIA), place: choice("Place", x.place, archive.places.map(t => t.ar)), sheikh: field("Speaker", x.sheikh), date: field("Hijri date (1448-07-15)", x.date, 0, "ltr") });
  f.url = field("Link", x.url, 0, "ltr");
  const save = () => {
    const v = Object.fromEntries(Object.entries(f).map(([k, o]) => [k, o.input.value.trim()]));
    if (!v.title || !/^https:\/\//.test(v.url)) return status("A title and an https:// link are required.", "error");
    if (v.date && !/^\d{4}(-\d{2}-\d{2})?$/.test(v.date)) return status("Date must be YYYY or YYYY-MM-DD.", "error");
    if (archive[list].some(y => y.url === v.url && (!entry || y.id !== entry.id))) return status("This link already exists in the archive.", "error");
    saveArchive("CP: archive " + v.title, a => {
      if (!entry) return a[list].push(Object.assign({ id: list[0] + Date.now().toString(36), hidden: false }, v));
      const t = a[list].find(y => y.id === entry.id);
      if (!t) throw new Error("This entry no longer exists.");
      Object.assign(t, v);
    });
  };
  return el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" }, ...Object.values(f).map(o => o.box),
    primary("Save", save), btn("Cancel", () => { archiveEdit = null; renderArchive(); })));
}

function renderArchive() {
  const box = boxes.archive;
  if (!archive) return box.replaceChildren(el("div", {}, "Loading…"));
  const out = [];
  Object.entries(LISTS).forEach(([list, name]) => {
    out.push(el("div", { class: "card-title", style: "margin-top:18px" }, name));
    archive[list].forEach(x => {
      const change = (msg, fn) => saveArchive("CP: " + msg + " " + x.title, fn);
      out.push(el("div", { class: "item" + (x.hidden ? " dim" : "") },
        el("div", { class: "item-main" }, x.title + (x.hidden ? " — hidden" : "")),
        btn("Edit", () => { archiveEdit = x.id; renderArchive(); }),
        btn(x.hidden ? "Show" : "Hide", () => change("visibility", a => { const t = a[list].find(y => y.id === x.id); if (t) t.hidden = !x.hidden; })),
        btn("Delete", () => { if (confirm("Delete \"" + x.title + "\"?")) change("delete", a => { a[list] = a[list].filter(y => y.id !== x.id); }); }, "danger")));
      if (archiveEdit === x.id) out.push(archiveForm(list, x));
    });
    out.push(archiveEdit === "new-" + list ? archiveForm(list, null)
      : el("div", { class: "item" }, btn("+ Add item", () => { archiveEdit = "new-" + list; renderArchive(); })));
  });
  Object.entries(GROUPS).forEach(([key, name]) => {
    out.push(el("div", { class: "card-title", style: "margin-top:18px" }, name));
    (archive[key] || []).forEach(x => out.push(el("div", { class: "item" }, el("div", { class: "item-main" }, x.ar + " — " + x.en),
      btn("Delete", () => {
        const field = key === "types" ? "type" : "place";
        if (archive.items.some(y => y[field] === x.ar)) return status("Cannot delete a value still used by archive items.", "error");
        if (confirm("Delete \"" + x.ar + "\"?")) saveArchive("CP: delete " + x.ar, a => { a[key] = a[key].filter(y => y.ar !== x.ar); });
      }, "danger"))));
    const ar = field("New name (Arabic)", "");
    const en = field("New name (English)", "", 0, "ltr");
    out.push(el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" }, ar.box, en.box, btn("+ Add", () => {
      const v = { ar: ar.input.value.trim(), en: en.input.value.trim() };
      if (!v.ar) return status("Enter the Arabic name.", "error");
      saveArchive("CP: add " + v.ar, a => { a[key] = (a[key] || []).filter(y => y.ar !== v.ar).concat(v); });
    }))));
  });
  box.replaceChildren(...out);
}



const dataStore = { asma: null, occasions: null, arbain: null, daily: null, virtues: null, manasik: null };
const contentStore = {};
const editorState = {};
const CONTENT_KINDS = { azkar: "Azkar", duas: "Duas", hadith: "Hadith" };
const ITEM_SPECS = [
  ["id", "ID", "ltr", 1],
  ["t", "Arabic text", "area", 0],
  ["en", "English text", "areaLtr", 0],
  ["refs", "Quran references (e.g. 2:255, 112:1-4)", "refs", 0],
  ["s", "Source (Arabic)", "text", 1],
  ["sEn", "Source (English)", "ltr", 0],
  ["g", "Hadith grade (Arabic)", "text", 0],
  ["n", "Repeat count", "num", 0],
  ["note", "Note (Arabic)", "area", 0],
  ["noteEn", "Note (English)", "areaLtr", 0]
];

function refsText(refs) {
  return (refs || []).map(r => r[0] + ":" + r[1] + (r[2] && r[2] !== r[1] ? "-" + r[2] : "")).join(", ");
}
function parseRefs(text) {
  const out = [];
  for (const part of String(text || "").split(/[,\n]/).map(x => x.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/);
    if (!m) throw new Error("Invalid Quran reference: " + part);
    const surah = +m[1], from = +m[2], to = +(m[3] || m[2]);
    if (surah < 1 || surah > 114 || from < 1 || to < from) throw new Error("Invalid Quran reference: " + part);
    out.push([surah, from, to]);
  }
  return out;
}

function itemForm(item, specs, onSave, onCancel) {
  const x = item || {};
  const fields = {};
  for (const [key, label, kind] of specs) {
    if (kind === "check") {
      const input = el("input", { type: "checkbox", style: "width:auto" });
      input.checked = !!x[key];
      fields[key] = { input, box: el("label", { style: "display:flex;gap:8px;margin-bottom:8px" }, input, label) };
    } else if (kind.startsWith("select:")) {
      fields[key] = choice(label, x[key] || kind.slice(7).split(",")[0], kind.slice(7).split(","));
    } else {
      const rows = kind.startsWith("area") ? 5 : 0;
      const dir = kind === "ltr" || kind === "areaLtr" || kind === "refs" || kind === "num" ? "ltr" : "rtl";
      const value = kind === "refs" ? refsText(x[key]) : (x[key] ?? "");
      fields[key] = field(label, value, rows, dir);
    }
  }
  const save = () => {
    const v = Object.assign({}, x);
    try {
      for (const [key, label, kind, req] of specs) {
        const input = fields[key].input;
        if (kind === "check") { v[key] = input.checked; continue; }
        const raw = input.value.trim();
        if (req && !raw) return status("Required field: " + label, "error");
        if (kind === "refs") {
          const refs = parseRefs(raw);
          if (refs.length) v[key] = refs; else delete v[key];
        } else if (kind === "num") {
          if (!raw) delete v[key];
          else if (!/^\d+$/.test(raw)) return status("Invalid number: " + label, "error");
          else v[key] = +raw;
        } else if (raw) v[key] = raw;
        else delete v[key];
      }
    } catch (e) { return status(e.message, "error"); }
    onSave(v);
  };
  return el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" },
    ...specs.map(([key]) => fields[key].box),
    primary("Save", save), btn("Cancel", onCancel)));
}

function saveData(path, message, mutate, indexKey, after) {
  return guard(async () => {
    let next, nextIndex;
    await commit(message, async ref => {
      next = await readFile(path, ref);
      const extra = (await mutate(next, ref)) || {};
      const files = Object.assign({}, extra);
      if (!("skipSelf" in files)) files[path] = JSON.stringify(next);
      delete files.skipSelf;
      if (indexKey) {
        nextIndex = await readFile("index.json", ref);
        nextIndex[indexKey] = await sha(files[path]);
        files["index.json"] = JSON.stringify(nextIndex);
      }
      return withManifest(ref, files);
    });
    if (nextIndex) index = nextIndex;
    if (after) after(next);
  }, PUBLISHED);
}

function renderList(box, key, cfg) {
  const st = editorState[key] || (editorState[key] = { edit: -2, query: "" });
  const data = cfg.data();
  if (!data) return box.replaceChildren(el("div", {}, "Loading…"));
  const search = field("Search", st.query, 0, "ltr");
  search.input.oninput = () => { st.query = search.input.value; const pos = search.input.selectionStart; renderList(box, key, cfg); const n = box.querySelector("input"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
  const q = st.query.trim().toLowerCase();
  const shown = data.map((item, i) => [item, i]).filter(([item]) => !q || cfg.label(item).toLowerCase().includes(q));
  const out = [search.box, el("div", { class: "card-desc" }, data.length + " items" + (shown.length > 80 ? " — showing first 80, use search" : ""))];
  const commitItems = (message, change) => saveData(cfg.path, message, next => {
    change(next);
    if (cfg.validate) cfg.validate(next);
  }, cfg.indexKey, next => { cfg.set(next); st.edit = -2; renderList(box, key, cfg); });
  shown.slice(0, 80).forEach(([item, i]) => {
    out.push(el("div", { class: "item" + (item.hidden ? " dim" : "") },
      el("div", { class: "item-main" }, cfg.label(item)),
      i > 0 && btn("▲", () => commitItems("CP: reorder " + key, next => next.splice(i - 1, 0, next.splice(i, 1)[0]))),
      i < data.length - 1 && btn("▼", () => commitItems("CP: reorder " + key, next => next.splice(i + 1, 0, next.splice(i, 1)[0]))),
      btn("Edit", () => { st.edit = i; renderList(box, key, cfg); }),
      btn("Delete", () => { if (confirm("Delete this item?")) commitItems("CP: delete " + cfg.label(item), next => next.splice(i, 1)); }, "danger")));
    if (st.edit === i) out.push(itemForm(item, cfg.specs,
      v => commitItems("CP: " + cfg.label(v), next => { next[i] = v; }),
      () => { st.edit = -2; renderList(box, key, cfg); }));
  });
  out.push(st.edit === -1
    ? itemForm(cfg.blank || {}, cfg.specs,
        v => commitItems("CP: add " + cfg.label(v), next => next.push(v)),
        () => { st.edit = -2; renderList(box, key, cfg); })
    : el("div", { class: "item" }, btn("+ Add item", () => { st.edit = -1; renderList(box, key, cfg); })));
  box.replaceChildren(...out);
}

const uniqueIds = items => {
  if (new Set(items.map(x => x.id)).size !== items.length) throw new Error("IDs must be unique.");
};

function renderDataLists() {
  renderList(boxes.asma, "asma", {
    path: "culture/asma.json", data: () => dataStore.asma, set: v => { dataStore.asma = v; },
    label: x => x.ar + " — " + x.en,
    specs: [["ar", "Name (Arabic)", "text", 1], ["tr", "Transliteration", "ltr", 1], ["m", "Meaning (Arabic)", "area", 1], ["en", "Meaning (English)", "areaLtr", 1]]
  });
  renderList(boxes.occasions, "occasions", {
    path: "calendar/occasions.json", data: () => dataStore.occasions, set: v => { dataStore.occasions = v; },
    label: x => x.d + "/" + x.m + " — " + x.ar,
    specs: [["m", "Hijri month", "num", 1], ["d", "Day", "num", 1], ["to", "To day (optional)", "num", 0],
      ["ar", "Occasion (Arabic)", "text", 1], ["en", "Occasion (English)", "ltr", 1],
      ["kind", "Type", "select:fast,eid,season", 1], ["remind", "Reminder", "check", 0]]
  });
  renderList(boxes.arbain, "arbain", {
    path: "hadith/arbain.json", data: () => dataStore.arbain, set: v => { dataStore.arbain = v; },
    label: x => x.h,
    specs: [["h", "Title (Arabic)", "text", 1], ["t", "Hadith text (Arabic)", "area", 1]]
  });
  renderList(boxes.daily, "daily", {
    path: "hadith/daily.json", indexKey: "daily", data: () => dataStore.daily, set: v => { dataStore.daily = v; },
    label: x => x.t.slice(0, 90) + " — " + x.s,
    specs: [["t", "Hadith text (Arabic)", "area", 1], ["s", "Source (Arabic)", "text", 1]]
  });
}

function renderChapters(box, kind) {
  const st = contentStore[kind];
  if (!st) return box.replaceChildren(el("div", {}, "Loading…"));
  const out = [];
  const saveChapter = (id, message, change, after) => saveData(kind + "/" + id + ".json", message, change, null, next => {
    st.chapters[id] = next;
    if (after) after(next);
    renderChapters(box, kind);
  });
  st.ids.forEach((id, ci) => {
    const ch = st.chapters[id] || { id, ar: id, en: "", items: [] };
    out.push(el("div", { class: "item" },
      el("div", { class: "item-main" }, ch.ar + " (" + (ch.items || []).length + ") — " + id),
      ci > 0 && btn("▲", () => saveData(kind + "/index.json", "CP: reorder " + kind, next => next.splice(ci - 1, 0, next.splice(ci, 1)[0]), null,
        next => { st.ids = next; renderChapters(box, kind); })),
      ci < st.ids.length - 1 && btn("▼", () => saveData(kind + "/index.json", "CP: reorder " + kind, next => next.splice(ci + 1, 0, next.splice(ci, 1)[0]), null,
        next => { st.ids = next; renderChapters(box, kind); })),
      btn(st.open === id ? "Close" : "Items", () => { st.open = st.open === id ? null : id; st.edit = -2; renderChapters(box, kind); }),
      btn("Edit chapter", () => { st.meta = st.meta === id ? null : id; renderChapters(box, kind); }),
      btn("Delete chapter", () => {
        if (!confirm("Delete chapter \"" + ch.ar + "\" and all its items?")) return;
        saveData(kind + "/index.json", "CP: delete chapter " + id, next => {
          const at = next.indexOf(id);
          if (at >= 0) next.splice(at, 1);
          return { [kind + "/" + id + ".json"]: null };
        }, null, next => { st.ids = next; delete st.chapters[id]; if (st.open === id) st.open = null; renderChapters(box, kind); });
      }, "danger")));
    if (st.meta === id) out.push(itemForm(ch,
      [["ar", "Chapter name (Arabic)", "text", 1], ["en", "Chapter name (English)", "ltr", 1], ["icon", "Icon", "ltr", 0],
       ["intro", "Introduction (Arabic)", "area", 0], ["introEn", "Introduction (English)", "areaLtr", 0]],
      v => saveChapter(id, "CP: chapter " + v.ar, next => Object.assign(next, v), () => { st.meta = null; }),
      () => { st.meta = null; renderChapters(box, kind); }));
    if (st.open === id) {
      (ch.items || []).forEach((item, i) => {
        out.push(el("div", { class: "item", style: "padding-inline-start:24px" },
          el("div", { class: "item-main" }, (item.t || refsText(item.refs) || item.id).slice(0, 100)),
          btn("Edit", () => { st.edit = i; renderChapters(box, kind); }),
          btn("Delete", () => { if (confirm("Delete this item?")) saveChapter(id, "CP: delete " + item.id, next => next.items.splice(i, 1)); }, "danger")));
        if (st.edit === i) out.push(itemForm(item, ITEM_SPECS,
          v => saveChapter(id, "CP: " + v.id, next => {
            if (next.items.some((y, j) => y.id === v.id && j !== i)) throw new Error("This ID is already in use.");
            next.items[i] = v;
          }, () => { st.edit = -2; }),
          () => { st.edit = -2; renderChapters(box, kind); }));
      });
      out.push(st.edit === -1
        ? itemForm({}, ITEM_SPECS,
            v => saveChapter(id, "CP: add " + v.id, next => {
              if (next.items.some(y => y.id === v.id)) throw new Error("This ID is already in use.");
              next.items.push(v);
            }, () => { st.edit = -2; }),
            () => { st.edit = -2; renderChapters(box, kind); })
        : el("div", { class: "item" }, btn("+ Add item", () => { st.edit = -1; renderChapters(box, kind); })));
    }
  });
  const newId = field("New chapter ID (English)", "", 0, "ltr");
  const newAr = field("New chapter name (Arabic)", "");
  const newEn = field("New chapter name (English)", "", 0, "ltr");
  out.push(el("div", { class: "divider" }), newId.box, newAr.box, newEn.box, primary("Add chapter", () => {
    const id = newId.input.value.trim(), ar = newAr.input.value.trim();
    if (!/^[a-z0-9_]+$/.test(id) || !ar) return status("Enter an English ID and the chapter name.", "error");
    if (st.ids.includes(id)) return status("This chapter already exists.", "error");
    saveData(kind + "/index.json", "CP: add chapter " + id, next => {
      next.push(id);
      return { [kind + "/" + id + ".json"]: JSON.stringify({ id, ar, en: newEn.input.value.trim(), icon: "menu_book_outlined", items: [] }) };
    }, null, next => {
      st.ids = next;
      st.chapters[id] = { id, ar, en: newEn.input.value.trim(), icon: "menu_book_outlined", items: [] };
      renderChapters(box, kind);
    });
  }));
  box.replaceChildren(...out);
}

function renderContent() {
  for (const kind of Object.keys(CONTENT_KINDS)) renderChapters(boxes[kind], kind);
}

const PRAYERS = { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };
function renderVirtues() {
  const box = boxes.virtues;
  const data = dataStore.virtues;
  if (!data) return box.replaceChildren(el("div", {}, "Loading…"));
  const st = editorState.virtues || (editorState.virtues = { prayer: "fajr", edit: -2 });
  const tabs = el("div", { class: "app-tabs" }, ...Object.entries(PRAYERS).map(([k, name]) =>
    el("button", { type: "button", class: "app-tab" + (k === st.prayer ? " active" : ""), onclick: () => { st.prayer = k; st.edit = -2; renderVirtues(); } }, name)));
  const cur = data[st.prayer] || { ayat: [], hadith: [] };
  const ayat = field("Virtue verses (e.g. 17:78, 24:36)", refsText((cur.ayat || []).map(r => [r[0], r[1], r[1]])), 3, "ltr");
  const save = (message, change) => saveData("prayer/virtues.json", message, next => {
    next[st.prayer] = next[st.prayer] || { ayat: [], hadith: [] };
    change(next[st.prayer]);
  }, null, next => { dataStore.virtues = next; st.edit = -2; renderVirtues(); });
  const out = [tabs, ayat.box, primary("Save verses", () => {
    let refs;
    try { refs = parseRefs(ayat.input.value); } catch (e) { return status(e.message, "error"); }
    save("CP: virtues ayat " + st.prayer, v => { v.ayat = refs.map(r => [r[0], r[1]]); });
  }), el("div", { class: "card-title", style: "margin-top:18px" }, "Virtue hadiths")];
  (cur.hadith || []).forEach((item, i) => {
    out.push(el("div", { class: "item" }, el("div", { class: "item-main" }, item.t.slice(0, 100) + " — " + item.s),
      btn("Edit", () => { st.edit = i; renderVirtues(); }),
      btn("Delete", () => { if (confirm("Delete this hadith?")) save("CP: delete virtue hadith", v => v.hadith.splice(i, 1)); }, "danger")));
    if (st.edit === i) out.push(itemForm(item, [["t", "Hadith text (Arabic)", "area", 1], ["s", "Source (Arabic)", "text", 1]],
      v => save("CP: virtue hadith", x => { x.hadith[i] = v; }),
      () => { st.edit = -2; renderVirtues(); }));
  });
  out.push(st.edit === -1
    ? itemForm({}, [["t", "Hadith text (Arabic)", "area", 1], ["s", "Source (Arabic)", "text", 1]],
        v => save("CP: add virtue hadith", x => x.hadith.push(v)),
        () => { st.edit = -2; renderVirtues(); })
    : el("div", { class: "item" }, btn("+ Add hadith", () => { st.edit = -1; renderVirtues(); })));
  box.replaceChildren(...out);
}


const MANASIK_MODES = { umrah: "Umrah", hajj: "Hajj" };
function pairsText(items, withUrl) {
  return (items || []).map(x => x.ar + " | " + x.en + (withUrl && x.url ? " | " + x.url : "")).join("\n");
}
function parsePairs(text, withUrl, label) {
  const out = [];
  for (const line of String(text || "").split("\n").map(x => x.trim()).filter(Boolean)) {
    const parts = line.split("|").map(x => x.trim());
    if (!parts[0] || !parts[1]) throw new Error(label + " lines must be: Arabic | English" + (withUrl ? " | https://… (optional)" : ""));
    const item = { ar: parts[0], en: parts[1] };
    if (withUrl && parts[2]) {
      if (!/^https:\/\//.test(parts[2])) throw new Error(label + " URL must start with https://");
      item.url = parts[2];
    }
    out.push(item);
  }
  return out;
}
function renderManasik() {
  const box = boxes.manasik;
  const data = dataStore.manasik;
  if (!data) return box.replaceChildren(el("div", {}, "Loading…"));
  const st = editorState.manasik || (editorState.manasik = { mode: "umrah", edit: -2 });
  const stages = data[st.mode] || [];
  const tabs = el("div", { class: "app-tabs" }, ...Object.entries(MANASIK_MODES).map(([k, name]) =>
    el("button", { type: "button", class: "app-tab" + (k === st.mode ? " active" : ""), onclick: () => { st.mode = k; st.edit = -2; renderManasik(); } }, name)));
  const commitStages = (message, change) => saveData(MANASIK, message, next => {
    next[st.mode] = next[st.mode] || [];
    change(next[st.mode]);
    uniqueIds(next[st.mode]);
    for (const stage of next[st.mode]) {
      if (!stage.id || !stage.ar || !stage.en || !stage.duaAr || !stage.duaEn)
        throw new Error("Every stage needs an ID, Arabic and English titles, and Arabic and English duas.");
      if (!stage.checks || !stage.checks.length) throw new Error("Stage " + stage.id + " needs at least one checklist item.");
      if (!stage.refs || !stage.refs.length) throw new Error("Stage " + stage.id + " needs at least one reference.");
    }
  }, "manasik", next => { dataStore.manasik = next; st.edit = -2; renderManasik(); });
  const stageForm = stage => {
    const x = stage || {};
    const f = {
      id: field("Stage ID (English, do not change existing IDs)", x.id, 0, "ltr"),
      ar: field("Title (Arabic)", x.ar),
      en: field("Title (English)", x.en, 0, "ltr"),
      duaAr: field("Dua (Arabic)", x.duaAr, 3),
      duaEn: field("Dua (English)", x.duaEn, 3, "ltr"),
      checks: field("Checklist (one per line: Arabic | English)", pairsText(x.checks), 4),
      refs: field("References (one per line: Arabic | English | https://… optional)", pairsText(x.refs, true), 4)
    };
    const save = () => {
      let checks, refs;
      try {
        checks = parsePairs(f.checks.input.value, false, "Checklist");
        refs = parsePairs(f.refs.input.value, true, "References");
      } catch (e) { return status(e.message, "error"); }
      const v = { id: f.id.input.value.trim(), ar: f.ar.input.value.trim(), en: f.en.input.value.trim(),
        duaAr: f.duaAr.input.value.trim(), duaEn: f.duaEn.input.value.trim(), checks, refs };
      if (!/^[a-z0-9_]+$/.test(v.id)) return status("Stage ID must be English letters, digits or underscores.", "error");
      if (!v.ar || !v.en || !v.duaAr || !v.duaEn) return status("Titles and duas are required in Arabic and English.", "error");
      if (!checks.length) return status("At least one checklist item is required.", "error");
      if (!refs.length) return status("At least one reference is required.", "error");
      commitStages("CP: manasik " + st.mode + " " + v.id, list => {
        if (list.some((y, j) => y.id === v.id && (!stage || j !== list.indexOf(list.find(z => z.id === stage.id)))))
          throw new Error("This stage ID is already in use in " + st.mode + ".");
        if (!stage) return list.push(v);
        const i = list.findIndex(y => y.id === stage.id);
        if (i < 0) throw new Error("This stage no longer exists.");
        list[i] = v;
      });
    };
    return el("div", { class: "item" }, el("div", { style: "flex:1 1 100%" },
      ...Object.values(f).map(o => o.box),
      primary("Save stage", save), btn("Cancel", () => { st.edit = -2; renderManasik(); })));
  };
  const out = [tabs, el("div", { class: "card-desc" }, stages.length + " stages — every stage needs a checklist and at least one documented reference.")];
  stages.forEach((stage, i) => {
    out.push(el("div", { class: "item" },
      el("div", { class: "item-main" }, (i + 1) + ". " + stage.ar + " — " + stage.en + " (" + stage.id + ")"),
      i > 0 && btn("▲", () => commitStages("CP: reorder manasik " + st.mode, list => list.splice(i - 1, 0, list.splice(i, 1)[0]))),
      i < stages.length - 1 && btn("▼", () => commitStages("CP: reorder manasik " + st.mode, list => list.splice(i + 1, 0, list.splice(i, 1)[0]))),
      btn("Edit", () => { st.edit = i; renderManasik(); }),
      btn("Delete", () => { if (confirm("Delete stage \"" + stage.ar + "\"?")) commitStages("CP: delete manasik " + stage.id, list => list.splice(i, 1)); }, "danger")));
    if (st.edit === i) out.push(stageForm(stage));
  });
  out.push(st.edit === -1 ? stageForm(null)
    : el("div", { class: "item" }, btn("+ Add stage", () => { st.edit = -1; renderManasik(); })));
  box.replaceChildren(...out);
}

const CATALOG_SPECS = {
  [RIWAYAT]: [["id", "ID", "ltr", 1], ["ar", "Riwayah (Arabic)", "text", 1], ["en", "Riwayah (English)", "ltr", 1],
    ["imamAr", "Imam (Arabic)", "text", 1], ["imamEn", "Imam (English)", "ltr", 1], ["type", "Type", "select:text", 1],
    ["textUrl", "Text URL", "ltr", 1], ["fontUrl", "Font URL", "ltr", 1], ["sizeBytes", "Size (bytes)", "num", 0],
    ["source", "Source (Arabic)", "text", 1], ["sourceEn", "Source (English)", "ltr", 0],
    ["hidden", "Hidden", "check", 0]],
  [TAFSIR]: [["id", "ID", "ltr", 1], ["apiId", "API ID", "num", 1], ["ar", "Tafsir (Arabic)", "text", 1], ["en", "Tafsir (English)", "ltr", 1],
    ["authorAr", "Author (Arabic)", "text", 1], ["authorEn", "Author (English)", "ltr", 1],
    ["language", "Language", "select:ar,en", 1], ["source", "Source (Arabic)", "text", 1], ["sourceEn", "Source (English)", "ltr", 0],
    ["hidden", "Hidden", "check", 0]]
};

function renderCatalog(box, data, path, label) {
  if (!data) return box.replaceChildren(el("div", {}, "Loading…"));
  const st = editorState[path] || (editorState[path] = { edit: -2 });
  const saveItems = (message, change) => saveData(path, message, next => {
    change(next.items);
    uniqueIds(next.items);
    if (next.items.some(x => (x.textUrl && !/^https:\/\//.test(x.textUrl)) || (x.fontUrl && !/^https:\/\//.test(x.fontUrl))))
      throw new Error("Download URLs must start with https://");
  }, null, next => {
    if (path === RIWAYAT) riwayat = next; else tafsir = next;
    st.edit = -2;
    renderCatalogs();
  });
  const out = [];
  (data.items || []).forEach((item, i) => {
    out.push(el("div", { class: "item" + (item.hidden ? " dim" : "") },
      el("div", { class: "item-main" }, item.ar + " — " + item.en + (item.hidden ? " (hidden)" : "")),
      btn("Edit", () => { st.edit = i; renderCatalogs(); }),
      btn(item.hidden ? "Show" : "Hide", () => saveItems("CP: visibility " + item.id, items => { items[i].hidden = !item.hidden; })),
      btn("Delete", () => { if (confirm("Delete \"" + item.ar + "\"?")) saveItems("CP: delete " + item.id, items => items.splice(i, 1)); }, "danger")));
    if (st.edit === i) out.push(itemForm(item, CATALOG_SPECS[path],
      v => saveItems("CP: " + label + " " + v.id, items => { items[i] = v; }),
      () => { st.edit = -2; renderCatalogs(); }));
  });
  out.push(st.edit === -1
    ? itemForm({}, CATALOG_SPECS[path],
        v => saveItems("CP: add " + label + " " + v.id, items => items.push(v)),
        () => { st.edit = -2; renderCatalogs(); })
    : el("div", { class: "item" }, btn("+ Add item", () => { st.edit = -1; renderCatalogs(); })));
  box.replaceChildren(...out);
}
function renderCatalogs() {
  renderCatalog(boxes.riwayat, riwayat, RIWAYAT, "Riwayat mushafs");
  renderCatalog(boxes.tafsir, tafsir, TAFSIR, "Tafsirs");
}

const QURAN_SOURCE_FIELDS = [
  ["version", "Source version", "ltr"],
  ["sourceAr", "Source name (Arabic)", "rtl"],
  ["sourceEn", "Source name (English)", "ltr"],
  ["officialUrl", "Official source URL", "ltr"],
  ["licenseAr", "License (Arabic)", "rtl"],
  ["licenseEn", "License (English)", "ltr"],
  ["chaptersUrl", "Chapters data URL", "ltr"],
  ["versesUrlTemplate", "Verses URL template — must contain {chapter}, may contain {page}", "ltr"],
  ["translationUrl", "English translation URL", "ltr"],
  ["fontUrlTemplate", "Page font URL template — must contain {page} or {page3}", "ltr"],
  ["bsmlFontUrl", "Basmala font URL", "ltr"],
  ["bsmlCode", "Basmala code in the Basmala font", "ltr"]
];

function renderQuranSource() {
  const box = boxes.quranSource;
  if (!box) return;
  const cur = quranSource || {};
  const fields = {};
  const out = [el("div", { class: "card-desc" },
    quranSource
      ? "The app fetches the mushaf and its fonts from these URLs and caches them on the device. Changing the version or URLs makes the app download a fresh copy."
      : "No Quran source settings file yet. Fill in the official URLs and save to create it on the site.")];
  const enabled = el("input", { type: "checkbox" });
  enabled.checked = cur.enabled === true;
  out.push(el("div", { class: "form-field" }, el("label", {}, "Enabled — allow downloading the mushaf and fonts"), enabled));
  const glyph = el("select", { dir: "ltr" }, el("option", { value: "v1" }, "QCF V1"), el("option", { value: "v2" }, "QCF V2"));
  glyph.value = cur.glyphVersion === "v2" ? "v2" : "v1";
  out.push(el("div", { class: "form-field" }, el("label", {}, "Mushaf glyph and font version"), glyph));
  for (const [key, label, dir] of QURAN_SOURCE_FIELDS) {
    fields[key] = field(label, cur[key] || "", key.startsWith("license") ? 3 : 0, dir);
    out.push(fields[key].box);
  }
  out.push(primary("Save & publish Quran source", () => {
    const next = { enabled: enabled.checked, glyphVersion: glyph.value };
    for (const [key] of QURAN_SOURCE_FIELDS) next[key] = fields[key].input.value.trim();
    const urls = ["officialUrl", "chaptersUrl", "versesUrlTemplate", "translationUrl", "fontUrlTemplate", "bsmlFontUrl"];
    if (!next.version) return status("Source version is required.", "error");
    if (urls.some(key => !/^https:\/\//.test(next[key]))) return status("All URLs must start with https://", "error");
    if (!next.versesUrlTemplate.includes("{chapter}")) return status("The verses URL template must contain {chapter}.", "error");
    if (!next.fontUrlTemplate.includes("{page}") && !next.fontUrlTemplate.includes("{page3}"))
      return status("The page font URL template must contain {page} or {page3}.", "error");
    if (!next.bsmlCode) return status("Basmala code is required.", "error");
    return guard(async () => {
      await commit("CP: quran source " + next.version, ref =>
        withManifest(ref, { [QURAN_SOURCE]: JSON.stringify(next) }));
      quranSource = next;
      renderQuranSource();
    }, PUBLISHED);
  }));
  box.replaceChildren(...out);
}

function card(tab, icon, title, desc, body, notSupport) {
  return el("div", { class: "card", "data-tab": tab, ...(notSupport ? { "data-not-support": "1" } : {}) }, el("div", { class: "card-header" }, el("div", { class: "card-icon blue" }, icon),
    el("div", {}, el("div", { class: "card-title" }, title), el("div", { class: "card-desc" }, desc))), body);
}

async function loadSite() {
  try {
    [index, live, archive, riwayat, tafsir, dataStore.asma, dataStore.occasions, dataStore.arbain, dataStore.daily, dataStore.virtues, dataStore.manasik] =
      await Promise.all([readFile("index.json"), readFile(HARAMAIN_LIVE), readFile(HARAMAIN_ARCHIVE), readFile(RIWAYAT), readFile(TAFSIR),
        readFile("culture/asma.json"), readFile("calendar/occasions.json"), readFile("hadith/arbain.json"),
        readFile("hadith/daily.json"), readFile("prayer/virtues.json"), readFile(MANASIK)]);
    await Promise.all(Object.keys(CONTENT_KINDS).map(async kind => {
      const ids = await readFile(kind + "/index.json");
      const chapters = {};
      await Promise.all(ids.map(async id => { chapters[id] = await readFile(kind + "/" + id + ".json"); }));
      contentStore[kind] = { ids, chapters, open: null, edit: -2, meta: null };
    }));
    try { quranSource = await readFile(QURAN_SOURCE); } catch (_) { quranSource = null; }
    renderArchive();
    renderLibrary();
    renderLive();
    renderQuranSource();
    renderCatalogs();
    renderContent();
    renderDataLists();
    renderVirtues();
    renderManasik();
  } catch (e) {
    boxes.library.replaceChildren(el("div", {}, "Could not load content: " + e.message), btn("Retry", loadSite));
  }
}

function build() {
  built = true;
  Object.assign(boxes, { library: el("div"), live: el("div"), archive: el("div"), riwayat: el("div"), tafsir: el("div"), quranSource: el("div"), feedback: el("div", {}, "Loading…"), azkar: el("div"), duas: el("div"), hadith: el("div"), asma: el("div"), occasions: el("div"), arbain: el("div"), daily: el("div"), virtues: el("div"), manasik: el("div") });
  const key = field("GitHub fine-grained token (Contents: Read and write, MZApps only)", token, 0, "ltr");
  key.input.type = "password";
  key.input.autocomplete = "off";
  const saveKey = () => {
    token = key.input.value.trim();
    try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch (_) {}
    status(token ? "Token saved in this browser." : "Token removed.", "success");
    loadSite();
  };
  root.replaceChildren(
    card("admin", "🔑", "Publish key", "Required to save Library and Haramain changes to the site", el("div", {}, key.box, primary("Save token", saveKey)), true),
    card("journey", "📚", "My Journey — Library", "Add, delete, hide and edit gates and topics", boxes.library),
    card("journey", "🔴", "My Journey — Haramain: Live", "Live stream channels from the Two Holy Mosques", boxes.live),
    card("journey", "🗂", "My Journey — Haramain: Archive", "Haramain archive: videos and audios only", boxes.archive),
    card("azkar", "🤲", "Azkar — Azkar", "Azkar chapters and items: add, edit and delete from the interface", boxes.azkar),
    card("azkar", "🤲", "Azkar — Duas", "Dua chapters and items: add, edit and delete from the interface", boxes.duas),
    card("azkar", "📜", "Azkar — Hadith", "Hadith chapters and items: add, edit and delete from the interface", boxes.hadith),
    card("azkar", "📜", "Azkar — Hadith: The Forty Nawawi", "The Forty Nawawi hadiths within Hadith", boxes.arbain),
    card("prayer", "🕌", "Prayer — Prayer virtues", "Verses and hadiths on the virtue of each prayer", boxes.virtues),
    card("journey", "✨", "My Journey — Learn, Islam and faith gate: The 99 Names of Allah", "Inside the Islam and faith gate in Learn; names and meanings in Arabic and English", boxes.asma),
    card("journey", "🌙", "My Journey — Hijri occasions", "Occasions and their reminders", boxes.occasions),
        card("journey", "🌿", "Home — Hadith of the day", "Daily hadith shown on the home screen", boxes.daily),
    card("journey", "🕋", "My Journey — Manasik Companion", "Umrah and Hajj stages with duas, checklists and documented references", boxes.manasik),
    card("quran", "🕋", "Quran — Official mushaf source", "Text, data, layout, translation and font URLs, their version and enablement — settings only, no Quran files on the site", boxes.quranSource),
    card("quran", "📖", "Quran — Riwayat mushafs", "Downloadable mushafs in riwayat other than Hafs", boxes.riwayat),
    card("quran", "📚", "Quran — Tafsirs", "In-app tafsir catalog", boxes.tafsir),
    card("admin", "✉", "Admin — Feedback", "Complaints and suggestions — MZIslamic/feedback", boxes.feedback));
  renderLibrary();
  renderLive();
  renderArchive();
  renderQuranSource();
  renderCatalogs();
  renderContent();
  renderDataLists();
  renderVirtues();
  renderManasik();
  window.cpApplyTab();
  loadSite();
  loadFeedback();
}

window.addEventListener("cp-role", () => { if (messages) renderFeedback(); });

window.addEventListener("cp-app", e => {
  const on = e.detail === "MZIslamic";
  root.style.display = on ? "block" : "none";
  if (on && !built) build();
});
