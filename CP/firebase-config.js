(function () {
  "use strict";

  var INJECTED = "__FIREBASE_CONFIG_B64__";      
  var PLACEHOLDER = "__FIREBASE_CONFIG" + "_B64__"; 
  var LOCAL = "";                                  

  var KEYS = {
    apikey: "apiKey", authdomain: "authDomain", databaseurl: "databaseURL",
    projectid: "projectId", storagebucket: "storageBucket",
    messagingsenderid: "messagingSenderId", appid: "appId", measurementid: "measurementId"
  };

  function canonical(key) {
    var n = String(key).toLowerCase().replace(/[^a-z]/g, "");
    for (var k in KEYS) {
      if (n === k || (n.length > k.length && n.slice(-k.length) === k)) return KEYS[k];
    }
    return null;
  }

  function unquote(v) {
    v = String(v).trim();
    var q = v.charAt(0);
    if ((q === '"' || q === "'" || q === "`") && v.charAt(v.length - 1) === q && v.length >= 2) {
      v = v.slice(1, -1).replace(/\\(["'`\\\/])/g, "$1");
    }
    return v;
  }

  function fromB64(s) {
    s = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function looksBase64(s) {
    s = s.replace(/\s+/g, "");
    return s.length >= 24 && /^[A-Za-z0-9+\/_-]+={0,2}$/.test(s);
  }

  function pick(obj, depth) {
    if (!obj || typeof obj !== "object" || depth > 4) return null;
    var cfg = {}, hit = false;
    Object.keys(obj).forEach(function (k) {
      var c = canonical(k);
      if (c && obj[k] != null && typeof obj[k] !== "object") { cfg[c] = String(obj[k]); hit = true; }
    });
    if (hit && cfg.apiKey && cfg.projectId) return cfg;
    var found = null;
    Object.keys(obj).some(function (k) { found = pick(obj[k], depth + 1); return !!found; });
    return found;
  }

  var PAIR = /("[^"]+"|'[^']+'|[A-Za-z_$][\w$.\-]*)\s*[:=]\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[^\s,;{}"'`]+)/g;

  function parse(text, depth) {
    if (depth > 5) return null;
    var t = String(text == null ? "" : text).replace(/^\uFEFF/, "").trim();
    if (!t) return null;

    if (looksBase64(t)) {
      try { var r = parse(fromB64(t), depth + 1); if (r) return r; } catch (e) {   }
    }
    try {
      var j = JSON.parse(t);
      if (typeof j === "string") return parse(j, depth + 1);
      var p = pick(j, 0);
      if (p) return p;
    } catch (e) {   }

    var cfg = {}, m;
    PAIR.lastIndex = 0;
    while ((m = PAIR.exec(t))) {
      var c = canonical(unquote(m[1]));
      if (c && !(c in cfg)) cfg[c] = unquote(m[2]);
    }
    return cfg.apiKey && cfg.projectId ? cfg : null;
  }

  function finish(cfg) {
    if (!cfg.authDomain) cfg.authDomain = cfg.projectId + ".firebaseapp.com";
    return cfg;
  }

  var source = LOCAL && LOCAL.trim() ? LOCAL : (INJECTED === PLACEHOLDER ? "" : INJECTED);
  window.__FIREBASE_CONFIG__ = null;
  window.__FIREBASE_CONFIG_ERROR__ = "";

  if (!source) {
    window.__FIREBASE_CONFIG_ERROR__ =
      "Firebase config is missing. Add the FIREBASE_CONFIG secret (Settings → Secrets and variables → Actions) and redeploy.";
    return;
  }
  var cfg = null;
  try { cfg = parse(source, 0); } catch (e) { cfg = null; }
  if (cfg) window.__FIREBASE_CONFIG__ = finish(cfg);
  else window.__FIREBASE_CONFIG_ERROR__ =
    "The FIREBASE_CONFIG secret was found but no apiKey and projectId could be read from it.";
})();
