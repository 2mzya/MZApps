/* MZApps: renders the home page (data-page="home") and app pages (data-page="app") */
(function () {
  "use strict";
  var PAGE = document.body.getAttribute("data-page");
  var BASE = PAGE === "app" ? "../" : "./";
  var SITE = "https://2mzya.github.io/MZApps/";
  var root = document.getElementById("root");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }
  // Arabic runs inside English text keep their own direction.
  function bidi(s) { return esc(s).replace(/[\u0600-\u06FF][\u0600-\u06FF\s\u061F]*[\u0600-\u06FF\u061F]/g, "<bdi>$&</bdi>"); }
  // **bold** and [text](link). Links are only allowed to be https:// or a relative path.
  function fmt(s) {
    return bidi(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\(((?:https:\/\/|[\w./-])[^)\s]*)\)/g, function (m, t, u) {
        var ext = /^https:/.test(u);
        return '<a href="' + u.replace(/"/g, "") + '"' + (ext ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + t + "</a>";
      });
  }
  function plain(s) { return String(s == null ? "" : s).replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); }
  function playUrl(u) { return /^https:\/\/play\.google\.com\/(store\/apps\/|apps\/)/i.test(String(u || "")) ? String(u) : ""; }
  // Only allow https links coming from app.json (blocks javascript: and other schemes).
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function safeFile(f) { return /^[\w.-]+$/.test(String(f || "")) ? String(f) : ""; }

  var APPS_WITH_PRIVACY = ["MZIslamic", "MZScreen", "HJN"];

  function footer(apps) {
    var pol = (apps || APPS_WITH_PRIVACY.map(function (n) { return { folder: n, name: n }; })).map(function (a) {
      return '<a href="' + BASE + esc(a.folder) + '/privacy/">' + esc(a.name) + ' Privacy</a>';
    }).join("");
    return '<footer class="foot"><nav><a href="' + BASE + '">Home</a>' + pol + '<a href="' + BASE + 'legal/">Terms of Use</a></nav>' +
      '<a href="https://2mzya.github.io/" rel="noopener">By Mohamad Z</a></footer>';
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
  async function localList() {
    try { var r = await fetch(BASE + "apps.json"); if (r.ok) { var j = await r.json(); if (Array.isArray(j)) return j; } } catch (e) {}
    return [];
  }
  async function apiList() {
    try {
      var g = ghInfo();
      var r = await fetch("https://api.github.com/repos/" + g.owner + "/" + g.repo + "/git/trees/HEAD?recursive=1");
      if (!r.ok) return [];
      return ((await r.json()).tree || [])
        .filter(function (t) { return t.type === "blob" && /^[^\/]+\/app\.json$/.test(t.path); })
        .map(function (t) { return t.path.split("/")[0]; });
    } catch (e) { return []; }
  }
  async function appFolders() {
    var hit = cached(); if (hit) return hit;
    var both = await Promise.all([localList(), apiList()]);
    var names = [];
    both[0].concat(both[1]).forEach(function (n) { if (typeof n === "string" && /^[\w.-]+$/.test(n) && names.indexOf(n) < 0) names.push(n); });
    if (names.length) { try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), v: names })); } catch (e) {} }
    return names;
  }

  var PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#00d4ff" d="M4 2.5v19L14 12z"/><path fill="#00f076" d="M4 2.5 17.5 10.2 14 12z"/>' +
    '<path fill="#ff3a44" d="M4 21.5 17.5 13.8 14 12z"/><path fill="#ffd400" d="M17.5 10.2 21 12l-3.5 1.8L14 12z"/></svg>';

  function playBtn(a, big) {
    var url = playUrl(a.googlePlay);
    var cls = "btn btn-play" + (big ? " btn-big" : "");
    if (url) return '<a class="' + cls + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" aria-label="Get ' + esc(a.name) + ' on Google Play">' + PLAY_SVG + '<span><small>Get it on</small>Google Play</span></a>';
    if (a.webApp) return ""; // web apps do not need a Play Store badge
    return '<span class="' + cls + '" aria-disabled="true">' + PLAY_SVG + '<span><small>Coming soon on</small>Google Play</span></span>';
  }

  async function renderHome() {
    root.innerHTML = '<h1 class="latin">MZApps</h1><p class="lead">Free Android apps and web apps with no ads and no tracking.</p><div id="apps" class="list"><div class="status">Loading…</div></div>' +
      '<div class="card note">🔒 No ads and no tracking. Our Android apps collect no personal data; the HJN web game shares the name you choose with other players. Each app has its own <b>Privacy Policy</b>.</div><div id="foot"></div>';
    var box = document.getElementById("apps");
    var foot = document.getElementById("foot");
    foot.innerHTML = footer();
    try {
      var names = await appFolders();
      var apps = (await Promise.all(names.map(function (n) {
        return fetch(n + "/app.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function (j) { return Object.assign({ folder: n }, j); }).catch(function () { return null; });
      }))).filter(Boolean);
      apps.sort(function (a, b) { return (a.order || 99) - (b.order || 99) || String(a.name).localeCompare(String(b.name)); });
      box.innerHTML = apps.length ? apps.map(function (a) {
        var play = playBtn(a, false);
        var web = safeUrl(a.webApp);
        return '<div class="item"><a class="app" href="' + esc(a.folder) + '/"><img src="' + esc(a.folder + "/" + (a.icon || "icon.png")) + '" alt="" width="56" height="56" loading="lazy">' +
          '<span class="app-text"><span class="app-name latin">' + esc(a.name) + (a.webApp ? '<span class="tag">Web app</span>' : '') + '</span><span class="app-desc">' + bidi(a.tagline || "") + '</span></span>' +
          '<span class="app-arrow" aria-hidden="true">→</span></a>' +
          '<div class="item-actions">' + play +
          (web ? '<a class="btn btn-dark btn-sm" href="' + esc(web) + '" target="_blank" rel="noopener noreferrer">▶ ' + esc(a.webLabel || "Open") + '</a>' : "") +
          '<a class="btn btn-ghost btn-sm" href="' + esc(a.folder) + '/privacy/">Privacy</a></div></div>';
      }).join("") : '<div class="status">No apps available.</div>';
      foot.innerHTML = footer(apps.map(function (a) { return { folder: a.folder, name: a.name }; }));
      addJsonLd({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: apps.map(function (a, i) {
        return { "@type": "ListItem", position: i + 1, url: SITE + a.folder + "/", name: a.name };
      }) });
    } catch (e) {
      box.innerHTML = '<div class="status">Could not load the app list. Please try again later.</div>';
    }
  }

  function addJsonLd(obj) {
    try {
      var s = document.createElement("script");
      s.type = "application/ld+json"; s.textContent = JSON.stringify(obj);
      document.head.appendChild(s);
    } catch (e) {}
  }

  function section(id, title, sub, body) {
    return '<section id="' + id + '" class="sec"><h2>' + esc(title) + '</h2>' + (sub ? '<p class="sub">' + sub + '</p>' : "") + body + '</section>';
  }

  function renderApp(a) {
    var folder = location.pathname.split("/").filter(Boolean).pop() || a.name;
    document.title = a.name + " – " + plain(a.tagline || "");
    var web = safeUrl(a.webApp);
    var primary = playUrl(a.googlePlay) ? { href: playUrl(a.googlePlay), label: "Get on Google Play", play: true } : (web ? { href: web, label: a.webLabel || "Open web app", play: false } : null);

    var h = '<div class="top"><a class="back" href="../">← Home</a></div><section class="hero"><img class="icon" src="' + esc(a.icon || "icon.png") + '" alt="' + esc(a.name) + ' icon" width="108" height="108">' +
      '<h1 class="latin">' + esc(a.name) + '</h1><p class="lead">' + bidi(a.description) + '</p>';
    if (a.chips && a.chips.length) h += '<ul class="chips">' + a.chips.map(function (c) { return '<li class="chip">' + esc(c) + '</li>'; }).join("") + '</ul>';
    h += '<div class="cta" id="cta">' + playBtn(a, true) +
      (web ? '<a class="btn btn-dark btn-big" href="' + esc(web) + '" target="_blank" rel="noopener noreferrer">▶ ' + esc(a.webLabel || "Open web app") + '</a>' : "") + '</div>' +
      '<div class="cta cta-2"><a class="btn btn-ghost" href="privacy/">Privacy Policy</a>' +
      '<button type="button" class="btn btn-ghost" id="share">Share</button></div></section>';

    // In-page navigation
    var nav = [];
    if ((a.groups || []).length) nav.push(["features", "Features"]);
    if ((a.shots || []).length || (a.screens || []).length) nav.push(["screens", "Screens"]);
    if ((a.faq || []).length) nav.push(["faq", "FAQ"]);
    if ((a.permissions || []).length) nav.push(["permissions", "Permissions"]);
    nav.push(["privacy", "Privacy"]);
    h += '<nav class="jump" aria-label="On this page">' + nav.map(function (n) { return '<a href="#' + n[0] + '">' + n[1] + '</a>'; }).join("") + '</nav>';

    // Features
    if ((a.groups || []).length) {
      var fh = "";
      a.groups.forEach(function (g) {
        fh += '<h3 class="grp">' + esc(g.title) + '</h3><div class="list">';
        (g.features || []).forEach(function (f) {
          fh += '<article class="card feat"><h4>' + esc(f.title) + (f.tag ? '<span class="tag">' + esc(f.tag) + '</span>' : "") + '</h4><p>' + fmt(f.summary) + '</p>' +
            (f.how ? '<details><summary>How it works</summary><p>' + fmt(f.how) + '</p></details>' : "") + '</article>';
        });
        fh += '</div>';
      });
      h += section("features", "Features", "Everything " + esc(a.name) + " can do.", fh);
    }

    // Screens: real screenshots when provided, plus the list of screens
    var sh = "";
    if ((a.shots || []).length) {
      sh += '<div class="shots" tabindex="0" aria-label="Screenshots">' + a.shots.filter(function (s) { return safeFile(s.file); }).map(function (s) {
        return '<figure><img src="screens/' + esc(s.file) + '" alt="' + esc(s.caption || a.name + " screenshot") + '" loading="lazy"><figcaption>' + esc(s.caption || "") + '</figcaption></figure>';
      }).join("") + '</div>';
    }
    if ((a.screens || []).length) {
      sh += '<div class="screens">' + a.screens.map(function (s) {
        return '<div class="screen"><b>' + esc(s.name) + '</b><span>' + fmt(s.summary) + '</span></div>';
      }).join("") + '</div>';
    }
    if (sh) h += section("screens", "Screens", "", sh);

    // FAQ
    if ((a.faq || []).length) {
      h += section("faq", "Frequently asked questions", "", '<div class="list faq">' + a.faq.map(function (q) {
        return '<details class="card"><summary>' + esc(q.q) + '</summary><p>' + fmt(q.a) + '</p></details>';
      }).join("") + '</div>');
      addJsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: a.faq.map(function (q) {
        return { "@type": "Question", name: q.q, acceptedAnswer: { "@type": "Answer", text: plain(q.a) } };
      }) });
    }

    // Permissions
    if (a.permissions && a.permissions.length) {
      h += section("permissions", "Permissions",
        a.webApp ? "What the web app uses. See the <a href=\"privacy/\">Privacy Policy</a> for what is shared." : "We never receive any of this data. You can revoke any permission in your device settings.",
        '<div class="perms">' + a.permissions.map(function (p) { return '<div class="perm"><b>' + esc(p.name) + '</b><span>' + esc(p.why) + '</span></div>'; }).join("") + '</div>');
    }

    // Privacy + links
    h += section("privacy", "Privacy & links", "",
      '<div class="card links"><p>' + (a.webApp ? 'No ads and no tracking. HJN shares the name and photo you choose with the players in your room.' : 'No ads, no tracking and no account. Your data stays on your device.') + '</p>' +
      '<p><a href="privacy/"><b>Read the ' + esc(a.name) + ' Privacy Policy</b></a> · <a href="../legal/">Terms of Use</a>' +
      '</p>' +
      '<div class="cta">' + playBtn(a, true) + (web ? '<a class="btn btn-dark btn-big" href="' + esc(web) + '" target="_blank" rel="noopener noreferrer">▶ ' + esc(a.webLabel || "Open web app") + '</a>' : "") + '</div></div>');

    h += '<div class="bottom-back"><a class="back" href="../">← Back to Home</a></div>' + footer();

    // Sticky call-to-action bar (appears after the hero buttons scroll away)
    if (primary) {
      h += '<div class="sticky" id="sticky" aria-hidden="true"><img src="' + esc(a.icon || "icon.png") + '" alt="" width="36" height="36"><span class="sticky-name">' + esc(a.name) + '</span>' +
        '<a class="btn ' + (primary.play ? "btn-play" : "btn-dark") + ' btn-sm" tabindex="-1" href="' + esc(primary.href) + '" target="_blank" rel="noopener noreferrer">' +
        (primary.play ? PLAY_SVG : "▶ ") + '<span>' + (primary.play ? "Google Play" : esc(primary.label)) + '</span></a></div>';
    }
    root.innerHTML = h;

    var share = document.getElementById("share");
    share.addEventListener("click", function () {
      var url = location.href.split("#")[0];
      if (navigator.share) navigator.share({ title: a.name, url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { share.textContent = "Link copied"; }, function () {});
    });

    var cta = document.getElementById("cta"), sticky = document.getElementById("sticky");
    if (cta && sticky && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        var on = !es[0].isIntersecting && es[0].boundingClientRect.top < 0;
        sticky.classList.toggle("on", on);
        sticky.setAttribute("aria-hidden", on ? "false" : "true");
        var link = sticky.querySelector("a"); if (link) link.tabIndex = on ? 0 : -1;
      });
      io.observe(cta);
    }

    var app = { "@context": "https://schema.org", "@type": a.webApp && !a.googlePlay ? "WebApplication" : "MobileApplication", name: a.name,
      description: plain(a.description), url: SITE + folder + "/", image: SITE + folder + "/" + (a.icon || "icon.png"),
      applicationCategory: a.webApp && !a.googlePlay ? "GameApplication" : (a.name === "MZIslamic" ? "LifestyleApplication" : "UtilitiesApplication"),
      operatingSystem: a.googlePlay ? "Android" : "Any", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      author: { "@type": "Person", name: "Mohamad Z", url: "https://2mzya.github.io/" } };
    if (playUrl(a.googlePlay)) app.installUrl = playUrl(a.googlePlay);
    addJsonLd(app);
  }

  (async function () {
    if (PAGE === "home") return renderHome();
    try { var res = await fetch("app.json"); if (!res.ok) throw new Error(res.status); renderApp(await res.json()); }
    catch (e) { root.innerHTML = '<div class="top"><a class="back" href="../">← Home</a></div><div class="status">Could not load app data.</div>' + footer(); }
  })();
})();
