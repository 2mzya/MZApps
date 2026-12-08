/* MZApps: renders the home page (data-page="home") and app pages (data-page="app") */
(function () {
  "use strict";
  var PAGE = document.body.getAttribute("data-page");
  var BASE = PAGE === "app" ? "../" : "./";
  var root = document.getElementById("root");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }
  function fmt(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>"); }

  function footer() {
    return '<footer class="foot"><nav><a href="' + BASE + '">Home</a><a href="' + BASE + 'legal/">Privacy &amp; Terms</a></nav>' +
      '<a href="https://2mzya.github.io/">BY Mohamad Z</a></footer>';
  }

  // Every folder containing app.json is an app.
  function ghInfo() {
    var h = location.hostname, p = location.pathname.split("/").filter(Boolean);
    if (/\.github\.io$/.test(h)) return { owner: h.split(".")[0], repo: p[0] || h };
    return { owner: "2mzya", repo: "MZApps" };
  }

  // App list: GitHub tree API first (new folders with app.json appear by themselves),
  // cached for 10 minutes; falls back to apps.json when the API is rate-limited or offline.
  var CACHE_KEY = "mzapps_folders", CACHE_MS = 10 * 60 * 1000;
  function cached() {
    try { var c = JSON.parse(sessionStorage.getItem(CACHE_KEY)); if (c && Date.now() - c.t < CACHE_MS) return c.v; } catch (e) {}
    return null;
  }
  async function appFolders() {
    var hit = cached(); if (hit) return hit;
    var names;
    try {
      var g = ghInfo();
      var r = await fetch("https://api.github.com/repos/" + g.owner + "/" + g.repo + "/git/trees/HEAD?recursive=1");
      if (!r.ok) throw new Error("api");
      names = ((await r.json()).tree || [])
        .filter(function (t) { return t.type === "blob" && /^[^\/]+\/app\.json$/.test(t.path); })
        .map(function (t) { return t.path.split("/")[0]; });
      if (!names.length) throw new Error("empty");
    } catch (e) {
      names = await (await fetch("apps.json")).json();
    }
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), v: names })); } catch (e) {}
    return names;
  }

  async function renderHome() {
    root.innerHTML = '<h1 class="latin">MZApps</h1><div id="apps" class="list"><div class="status">Loading…</div></div>' +
      '<div class="card" style="margin-top:28px;text-align:center">🔒 No ads, no accounts, no personal data collected. <a href="legal/"><b>Privacy &amp; Terms</b></a></div>' + footer();
    var box = document.getElementById("apps");
    try {
      var names = await appFolders();
      var apps = (await Promise.all(names.map(function (n) {
        return fetch(n + "/app.json").then(function (r) { return r.json(); })
          .then(function (j) { return Object.assign({ folder: n }, j); }).catch(function () { return null; });
      }))).filter(Boolean);
      apps.sort(function (a, b) { return (a.order || 99) - (b.order || 99); });
      box.innerHTML = apps.length ? apps.map(function (a) {
        return '<a class="app" href="' + esc(a.folder) + '/"><img src="' + esc(a.folder + "/" + (a.icon || "icon.png")) + '" alt="" width="56" height="56" loading="lazy">' +
          '<span class="app-text"><span class="app-name latin">' + esc(a.name) + '</span><span class="app-desc">' + esc(a.tagline || "") + '</span></span>' +
          '<span class="app-arrow" aria-hidden="true">→</span></a>';
      }).join("") : '<div class="status">No apps available.</div>';
    } catch (e) {
      box.innerHTML = '<div class="status">Could not load the app list. Please try again later.</div>';
    }
  }


  /* ---- Auto-detect size and version from the APK files (HTTP Range requests, no full download) ---- */
  async function range(url, a, b) {
    var r = await fetch(url, { headers: { Range: "bytes=" + a + "-" + b } });
    if (r.status !== 206) { if (r.body && r.body.cancel) r.body.cancel(); throw new Error("no range"); }
    return new DataView(await r.arrayBuffer());
  }
  function axmlInfo(buf) {
    var v = new DataView(buf), pos = 8, strs = [], out = {}, i, k;
    while (pos + 8 <= v.byteLength) {
      var type = v.getUint16(pos, true), size = v.getUint32(pos + 4, true);
      if (type === 1) {
        var n = v.getUint32(pos + 8, true), utf8 = (v.getUint32(pos + 16, true) & 256) !== 0, ss = v.getUint32(pos + 20, true);
        for (i = 0; i < n; i++) {
          var o = pos + ss + v.getUint32(pos + 28 + i * 4, true), l, s = "";
          if (utf8) {
            l = v.getUint8(o); o += (l & 0x80) ? 2 : 1;
            var bl = v.getUint8(o); if (bl & 0x80) { bl = ((bl & 0x7f) << 8) | v.getUint8(o + 1); o += 2; } else o += 1;
            s = new TextDecoder().decode(new Uint8Array(buf, o, bl));
          } else {
            l = v.getUint16(o, true); o += 2; if (l & 0x8000) { l = ((l & 0x7fff) << 16) | v.getUint16(o, true); o += 2; }
            for (k = 0; k < l; k++) s += String.fromCharCode(v.getUint16(o + k * 2, true));
          }
          strs.push(s);
        }
      } else if (type === 0x102) {
        var el = strs[v.getUint32(pos + 20, true)];
        var as = v.getUint16(pos + 24, true), ac = v.getUint16(pos + 28, true);
        for (i = 0; i < ac; i++) {
          var a = pos + 16 + as + i * 20, an = strs[v.getUint32(a + 4, true)];
          if (el === "manifest" && an === "versionName") { var raw = v.getUint32(a + 8, true); if (raw !== 0xFFFFFFFF) out.version = strs[raw]; }
          if (el === "uses-sdk" && an === "minSdkVersion") out.minSdk = v.getUint32(a + 16, true);
        }
        if (el === "uses-sdk") return out;
      }
      pos += size;
    }
    return out;
  }
  var ANDROID = { 21: "5.0", 22: "5.1", 23: "6.0", 24: "7.0", 25: "7.1", 26: "8.0", 27: "8.1", 28: "9", 29: "10", 30: "11", 31: "12", 32: "12L", 33: "13", 34: "14", 35: "15", 36: "16" };
  async function apkVersion(url, total) {
    var tl = Math.min(total, 262144), ts = total - tl, tail = await range(url, ts, total - 1), e = -1, i;
    for (i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("zip");
    var cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
    var cd = cdOff >= ts ? new DataView(tail.buffer, tail.byteOffset + cdOff - ts, cdSize) : await range(url, cdOff, cdOff + cdSize - 1);
    var p = 0, hit = null, dec = new TextDecoder();
    while (p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50) {
      var nl = cd.getUint16(p + 28, true), el = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
      if (dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl)) === "AndroidManifest.xml") {
        hit = { method: cd.getUint16(p + 10, true), csize: cd.getUint32(p + 20, true), lo: cd.getUint32(p + 42, true) }; break;
      }
      p += 46 + nl + el + cl;
    }
    if (!hit) throw new Error("manifest");
    var lh = await range(url, hit.lo, hit.lo + 29), off = hit.lo + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    var d = await range(url, off, off + hit.csize - 1), bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength), buf;
    if (hit.method === 8) buf = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    else buf = bytes.slice().buffer;
    return axmlInfo(buf);
  }
  function detectApkInfo(dls) {
    dls.forEach(function (d, idx) {
      fetch(d.file, { method: "HEAD" }).then(function (r) {
        var n = +r.headers.get("content-length");
        if (!n) return;
        var el = document.querySelector('.size[data-file="' + d.file + '"]');
        if (el) el.textContent = (n / 1e6).toFixed(1) + " MB";
        if (idx === 0) return apkVersion(d.file, n).then(function (info) {
          var parts = [];
          if (info.version) parts.push("Version " + info.version);
          if (info.minSdk) parts.push("Requires Android " + (ANDROID[info.minSdk] || "API " + info.minSdk) + "+");
          document.getElementById("meta").textContent = parts.join(" · ");
        });
      }).catch(function () {});
    });
  }

  function playBtn(a) {
    var svg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#00d4ff" d="M4 2.5v19L14 12z"/><path fill="#00f076" d="M4 2.5 17.5 10.2 14 12z"/>' +
      '<path fill="#ff3a44" d="M4 21.5 17.5 13.8 14 12z"/><path fill="#ffd400" d="M17.5 10.2 21 12l-3.5 1.8L14 12z"/></svg>';
    return a.googlePlay
      ? '<a class="btn btn-play" href="' + esc(a.googlePlay) + '" target="_blank" rel="noopener">' + svg + '<span><small>Get it on</small>Google Play</span></a>'
      : '<span class="btn btn-play" aria-disabled="true">' + svg + '<span><small>Coming soon on</small>Google Play</span></span>';
  }

  function renderApp(a) {
    document.title = a.name;
    var dls = a.downloads || [];
    var h = '<div class="top"><a class="back" href="../">← Home</a></div><section class="hero"><img class="icon" src="' + esc(a.icon || "icon.png") + '" alt="" width="108" height="108">' +
      '<h1 class="latin">' + esc(a.name) + '</h1><p class="lead">' + esc(a.description) + '</p>';
    if (a.chips && a.chips.length) h += '<ul class="chips">' + a.chips.map(function (c) { return '<li class="chip">' + esc(c) + '</li>'; }).join("") + '</ul>';
    h += '<div class="cta">' + playBtn(a) + (dls.length ? '<a class="btn btn-dark" href="#download">⬇ Download APK</a>' : "") + '</div></section>';

    (a.groups || []).forEach(function (g) {
      h += '<h2>' + esc(g.title) + '</h2><div class="list">';
      (g.features || []).forEach(function (f) {
        h += '<article class="card feat"><h3>' + esc(f.title) + (f.tag ? '<span class="tag">' + esc(f.tag) + '</span>' : "") + '</h3><p>' + fmt(f.summary) + '</p>' +
          (f.how ? '<details><summary>How it works</summary><p>' + fmt(f.how) + '</p></details>' : "") + '</article>';
      });
      h += '</div>';
    });

    if (dls.length) {
      h += '<h2 id="download">Download</h2><p class="sub" id="meta"></p><div class="list dl">';
      dls.forEach(function (d) {
        h += '<a class="app" href="' + esc(d.file) + '" download><span class="app-text"><span class="app-name">' + esc(d.label) +
          (d.recommended ? '<span class="tagline">Recommended</span>' : "") + '</span><span class="app-desc">' + esc(d.note || "") + '</span></span>' +
          '<span class="size" data-file="' + esc(d.file) + '"></span><span class="app-arrow">↓</span></a>';
      });
      h += '</div><p class="note">Not sure which file? Pick <b>Universal</b>; it works on every device. Modern 64-bit phones can use the smaller <b>arm64</b> build. Android may ask you to allow installs from this source.</p>';
    }

    if (a.permissions && a.permissions.length) {
      h += '<h2>Permissions</h2><p class="sub">We never receive any of this data. You can revoke any permission in your device settings.</p><div class="perms">' +
        a.permissions.map(function (p) { return '<div class="perm"><b>' + esc(p.name) + '</b><span>' + esc(p.why) + '</span></div>'; }).join("") + '</div>';
    }
    h += '<div class="bottom-back"><a class="back" href="../">← Back to Home</a></div>' + footer();
    root.innerHTML = h;
    detectApkInfo(dls);
  }

  (async function () {
    if (PAGE === "home") return renderHome();
    try { renderApp(await (await fetch("app.json")).json()); }
    catch (e) { root.innerHTML = '<div class="top"><a class="back" href="../">← Home</a></div><div class="status">Could not load app data.</div>' + footer(); }
  })();
})();
