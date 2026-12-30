  import { initializeApp }             from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
  import { initializeAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
           browserSessionPersistence, inMemoryPersistence }
                                        from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
  import { getFirestore, doc, getDoc, setDoc, deleteDoc, getDocs, collection, serverTimestamp }
                                        from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

  const firebaseConfig = window.__FIREBASE_CONFIG__;

  let app, auth, fs, initError = null;
  try {
    if (!firebaseConfig) throw new Error(window.__FIREBASE_CONFIG_ERROR__ || "Missing Firebase config.");
    app = initializeApp(firebaseConfig);
    let storageOk = false;
    try { sessionStorage.setItem("__t", "1"); sessionStorage.removeItem("__t"); storageOk = true; } catch (_) {}
    auth = initializeAuth(app, {
      persistence: storageOk
        ? [browserSessionPersistence, inMemoryPersistence]
        : [inMemoryPersistence],
    });
    fs = getFirestore(app);
  } catch (e) {
    initError = e;
    console.error("Firebase init failed", e);
  }

  const APPS = {
    MZScreen:  { icon: "📺", screen: true,  collection: "MZScreen",  field: "app" },
    MZIslamic: { icon: "🕌", screen: false, collection: "MZIslamic", field: "app",
                 legacy: { collection: "MZIslamic", field: "islamic" } },
  };
  const AUTH_DOMAIN = "mzapps.app";
  let ROOT = "MZScreen";
  try { const saved = localStorage.getItem("mzapps_cp_app"); if (saved && APPS[saved]) ROOT = saved; } catch (_) {}
  let hijriOffset = 0;
  let legacyApp = null;

  const $ = id => document.getElementById(id);
  const settingsRef = () => doc(fs, APPS[ROOT].collection, "settings");

  function showPage(page) {
    $("login-page").style.display     = page === "login"     ? "flex" : "none";
    $("dashboard-page").style.display = page === "dashboard" ? "block" : "none";
  }

  function showStatus(msg, type) {
    const bar = $("status-bar");
    bar.textContent = msg;
    bar.className = "status-bar " + type;
    clearTimeout(bar._t);
    bar._t = setTimeout(() => { bar.className = "status-bar"; }, 4500);
  }

  function errMsg(e) {
    if (e && e.code === "permission-denied") return "Permission denied. Check the Firestore rules and that you are signed in.";
    if (e && e.code === "unavailable") return "No connection to Firebase. Try again.";
    return (e && e.message) || String(e);
  }

  function setBtnLoading(id, loading) {
    const btn = $(id);
    btn.classList.toggle("loading", loading);
    btn.disabled = loading;
  }

  async function run(btnId, okMsg, fn) {
    setBtnLoading(btnId, true);
    const slow = setTimeout(() => showStatus("Still saving… check your connection. The change is applied once you are back online.", "error"), 12000);
    try { await fn(); clearTimeout(slow); showStatus(okMsg, "success"); }
    catch (e) { clearTimeout(slow); showStatus("Failed to save: " + errMsg(e), "error"); }
    setBtnLoading(btnId, false);
  }

  let enteredUid = null;
  function enterDashboard(user) {
    if (enteredUid === user.uid) return; 
    enteredUid = user.uid;
    $("user-display").textContent = (user.email || "").replace(/@mzapps\.app$/i, "");
    showPage("dashboard");
    loadRole(user).then(ok => { if (ok) loadData(); });
  }

  const SUB_TABS = {
    MZScreen:  [["m1", "Message 1"], ["m2", "Message 2"], ["hijri", "Hijri Date"], ["settings", "Settings & Publishing"]],
    MZIslamic: [["quran", "Quran"], ["prayer", "Prayer"], ["azkar", "Azkar"], ["journey", "My Journey"], ["admin", "Admin"]],
  };
  const chosen = {};
  try { Object.keys(SUB_TABS).forEach(app => { const t = localStorage.getItem("mzapps_cp_tab_" + app); if (t) chosen[app] = t; }); } catch (_) {}
  let role = null, scope = null, myIds = [];

  const allowedApps = () => scope ? Object.keys(APPS).filter(a => scope.includes(a)) : Object.keys(APPS);

  function allowedTabs() {
    if (!allowedApps().includes(ROOT)) return [];
    return SUB_TABS[ROOT].filter(([id]) => role === "support" ? id === "admin" : true);
  }

  function applyTab() {
    const tabs = allowedTabs();
    const current = tabs.some(t => t[0] === chosen[ROOT]) ? chosen[ROOT] : (tabs[0] && tabs[0][0]);
    const box = $("sub-tabs");
    box.innerHTML = "";
    tabs.forEach(([id, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "app-tab" + (id === current ? " active" : "");
      b.textContent = label;
      b.onclick = () => { chosen[ROOT] = id; try { localStorage.setItem("mzapps_cp_tab_" + ROOT, id); } catch (_) {} applyTab(); };
      box.appendChild(b);
    });
    document.querySelectorAll("[data-tab]").forEach(c => { c.hidden = !(c.dataset.tab || "").split(" ").includes(current) || (c.dataset.ownerOnly && role !== "owner") || (c.dataset.notSupport && role === "support"); });
    if ((current === "settings" || current === "admin") && role === "owner") loadAdmins();
  }
  window.cpApplyTab = applyTab;

  async function loadRole(user) {
    const email = user.email || "";
    myIds = [user.uid, email];
    if (email.endsWith("@" + AUTH_DOMAIN)) myIds.push(email.split("@")[0]);
    myIds = myIds.filter(Boolean);
    let failed = false, data = null;
    for (const id of myIds) {
      try {
        const snap = await getDoc(doc(fs, "Admins", id));
        if (snap.exists()) { data = snap.data(); break; }
      } catch (_) { failed = true; }
    }
    if (data) {
      const r = String(data.role || "editor").toLowerCase();
      role = r === "admin" || r === "owner" ? "owner" : r === "editor" ? "editor" : "support";
      scope = role === "owner" ? null : Object.keys(APPS).filter(a => a === data.app && (role !== "support" || a === "MZIslamic"));
    } else if (!failed) {
      scope = [];
    }
    window.cpRole = role;
    const apps = allowedApps();
    if (!apps.includes(ROOT) && apps.length) ROOT = apps[0];
    if (!apps.length) {
      renderTabs();
      showStatus(data ? "No app is assigned to your account. Ask the owner." : "Your account is not in Admins. ID: " + user.uid, "error");
    }
    return apps.length > 0;
  }

  async function loadAdmins() {
    const body = $("admins-body"), app = ROOT;
    $("admins-app").textContent = app;
    body.textContent = "Loading…";
    const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const roles = app === "MZIslamic" ? ["owner", "editor", "support"] : ["owner", "editor"];
    const roleSelect = value => {
      const s = make("select", "btn-sm");
      roles.forEach(r => s.add(new Option(r, r)));
      s.value = value;
      return s;
    };
    const entry = r => r === "owner" ? { role: r } : { role: r, app };
    const act = async fn => {
      try { await fn(); showStatus("Saved.", "success"); }
      catch (e) { showStatus("Failed: " + errMsg(e), "error"); }
      await loadAdmins();
    };
    try {
      const list = await getDocs(collection(fs, "Admins"));
      if (app !== ROOT) return;
      body.innerHTML = "";
      const known = new Set();
      list.forEach(d => {
        const data = d.data();
        known.add(d.id);
        let r = String(data.role || "editor").toLowerCase();
        if (r === "admin") r = "owner";
        if (r !== "owner" && data.app && data.app !== app) return;
        const row = make("div", "item");
        const label = (data.name ? data.name + "\n" : "") + d.id + (r !== "owner" && !data.app ? "\nNo app assigned" : "");
        const select = roleSelect(roles.includes(r) ? r : "editor");
        select.onchange = () => act(() => setDoc(d.ref, entry(select.value), { merge: true }));
        const del = make("button", "btn-sm danger", "Delete");
        del.onclick = () => { if (confirm("Remove " + (data.name || d.id) + " from Admins?")) act(() => deleteDoc(d.ref)); };
        select.disabled = del.disabled = myIds.includes(d.id);
        row.append(make("div", "item-main", label), select);
        if (r !== "owner" && !data.app) {
          const assign = make("button", "btn-sm", "Assign to " + app);
          assign.onclick = () => act(() => setDoc(d.ref, entry(select.value), { merge: true }));
          row.append(assign);
        }
        row.append(del);
        body.appendChild(row);
      });
      const row = make("div", "item");
      const id = make("input", "btn-sm item-main");
      id.placeholder = "UID, email or username";
      const select = roleSelect("editor");
      const add = make("button", "btn-sm", "+ Add");
      add.onclick = () => {
        const v = id.value.trim();
        if (!v || v.includes("/")) return showStatus("Enter a valid ID.", "error");
        if (known.has(v) && !confirm(v + " is already in Admins. Replace its role and app?")) return;
        act(() => setDoc(doc(fs, "Admins", v), entry(select.value), { merge: true }));
      };
      row.append(id, select, add);
      body.appendChild(row);
    } catch (e) {
      body.textContent = "Could not load admins: " + errMsg(e);
    }
  }

  function renderTabs() {
    const box = $("app-tabs");
    box.innerHTML = "";
    allowedApps().forEach(name => {
      const b = document.createElement("button");
      b.className = "app-tab" + (name === ROOT ? " active" : "");
      b.textContent = APPS[name].icon + "  " + name;
      b.onclick = () => selectApp(name);
      box.appendChild(b);
    });
    $("update-app-name").textContent = ROOT;
    $("update-desc").textContent = "Stored in " + APPS[ROOT].collection + "/settings → " + APPS[ROOT].field +
      ". Any difference between LV and the installed version prompts the update.";
    $("screen-only").style.display = APPS[ROOT].screen ? "block" : "none";
    window.dispatchEvent(new CustomEvent("cp-app", { detail: ROOT }));
    applyTab();
  }

  function selectApp(name) {
    if (!APPS[name] || name === ROOT) return;
    ROOT = name;
    try { localStorage.setItem("mzapps_cp_app", name); } catch (_) {}
    loadData();
  }

  function fillUpdate(cfg) {
    $("gate-enabled").checked = cfg.enabled === true;
    $("lv-input").value = cfg.version != null ? String(cfg.version) : "";
  }

  async function loadData() {
    renderTabs();
    const root = ROOT, info = APPS[root];
    $("legacy-box").style.display = "none";
    legacyApp = null;
    try {
      const [sSnap, m1Snap, m2Snap, hSnap, lSnap] = await Promise.all([
        getDoc(settingsRef()),
        info.screen ? getDoc(doc(fs, root, "m1")) : null,
        info.screen ? getDoc(doc(fs, root, "m2")) : null,
        info.screen ? getDoc(doc(fs, root, "hijri_date")) : null,
        info.legacy ? getDoc(doc(fs, info.legacy.collection, "settings")) : null,
      ]);
      if (root !== ROOT) return; 

      const cfg = (sSnap.exists() && sSnap.data()[info.field]) || null;
      fillUpdate(cfg || {});

      const old = lSnap && lSnap.exists() ? lSnap.data()[info.legacy.field] : null;
      if (old && typeof old === "object" && JSON.stringify(old) !== JSON.stringify(cfg)) {
        legacyApp = old;
        $("legacy-text").textContent = "Older settings exist at " + info.legacy.collection + "/settings → " + info.legacy.field +
          ". Copy them to " + info.collection + "/settings → " + info.field + " (this replaces the values shown below).";
        $("legacy-box").style.display = "block";
      }
      if (!info.screen) return;

      const fill = (p, snap) => {
        const d = snap && snap.exists() ? snap.data() : {};
        $(p + "-text").value      = d.text || "";
        $(p + "-font-size").value = d.font_size || 42;
        $(p + "-font").value      = String(d.font || "kufi").toLowerCase();
      };
      fill("m1", m1Snap);
      fill("m2", m2Snap);

      const h = hSnap && hSnap.exists() ? hSnap.data().offset : 0;
      hijriOffset = typeof h === "number" ? h : 0;
      $("offset-display").textContent = hijriOffset;
    } catch (e) {
      showStatus("Could not load data: " + errMsg(e), "error");
    }
  }

  window.handleLogin = async function () {
    const username = $("username-input").value.trim().split("@")[0].trim();
    const password = $("password-input").value;
    const errBox = $("login-error"), btn = $("login-btn");
    errBox.style.display = "none";

    if (initError) {
      errBox.textContent = initError.message;
      errBox.style.display = "block";
      return;
    }
    if (!username || !password) {
      errBox.textContent = "Please fill in both fields.";
      errBox.style.display = "block";
      return;
    }

    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
      const cred = await Promise.race([
        signInWithEmailAndPassword(auth, username + "@" + AUTH_DOMAIN, password),
        new Promise((_, rej) => setTimeout(() => rej({ code: "timeout" }), 20000)),
      ]);
      enterDashboard(cred.user);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "Sign In";
      errBox.textContent =
          ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(e.code) ? "Invalid username or password."
        : e.code === "auth/too-many-requests" ? "Too many attempts. Wait a moment and try again."
        : e.code === "timeout" ? "Sign-in timed out. Check your connection, or open the page in a normal browser tab."
        : e.code === "auth/operation-not-allowed" ? "Email/Password sign-in is not enabled in Firebase Authentication."
        : (e.code ? e.code + " — " : "") + (e.message || "");
      errBox.style.display = "block";
    }
  };

  window.handleLogout = async function () {
    try { await signOut(auth); } catch (e) { showStatus("Sign-out failed: " + errMsg(e), "error"); return; }
    $("password-input").value = "";
  };

  function saveText(which) {
    const label = which === "m1" ? "Message 1" : "Message 2";
    return run("save-" + which + "-btn", label + " saved successfully.", () =>
      setDoc(doc(fs, ROOT, which), {
        text:       $(which + "-text").value.trim(),
        font_size:  Math.min(120, Math.max(12, parseFloat($(which + "-font-size").value) || 42)),
        font:       $(which + "-font").value,
        updated_at: serverTimestamp(),
      }));
  }
  window.saveM1 = () => saveText("m1");
  window.saveM2 = () => saveText("m2");

  window.changeOffset = function (delta) {
    hijriOffset = Math.max(-7, Math.min(7, hijriOffset + delta));
    $("offset-display").textContent = hijriOffset;
  };
  window.saveHijri = () => run("save-hijri-btn", "Hijri offset saved successfully.", () =>
    setDoc(doc(fs, ROOT, "hijri_date"), { offset: hijriOffset, updated_at: serverTimestamp() }));

  const mergeApp = patch => setDoc(settingsRef(), { [APPS[ROOT].field]: patch }, { merge: true });

  window.saveGate = function () {
    const enabled = $("gate-enabled").checked;
    return run("save-gate-btn", "Update gate " + (enabled ? "enabled" : "disabled") + ".", () => mergeApp({ enabled }));
  };

  window.saveLV = function () {
    const v = $("lv-input").value.trim();
    if (!v) { showStatus("Enter the latest version first.", "error"); return; }
    return run("save-lv-btn", ROOT + ": latest version (LV) saved successfully.", () => mergeApp({ version: v }));
  };

  window.migrateLegacy = function () {
    if (!legacyApp) return;
    return run("legacy-btn", "Copied. The app now reads its update settings from " + APPS[ROOT].collection + "/settings.", async () => {
      await mergeApp(legacyApp);
      await loadData();
    });
  };

  $("password-input").addEventListener("keydown", e => { if (e.key === "Enter") window.handleLogin(); });
  $("username-input").addEventListener("keydown", e => { if (e.key === "Enter") $("password-input").focus(); });

  if (initError) {
    const b = $("login-error");
    b.textContent = initError.message;
    b.style.display = "block";
  }

  if (!initError) onAuthStateChanged(auth, user => {
    if (user) {
      enterDashboard(user);
    } else {
      if (enteredUid) return location.reload();
      showPage("login");
      $("login-btn").disabled = false;
      $("login-btn").textContent = "Sign In";
    }
  });
