#!/usr/bin/env python3
"""Fails the deploy when the site is inconsistent (missing files, bad JSON, conflicting lists).

Run locally:  python3 scripts/check_site.py
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
errors = []
err = errors.append


def load(path):
    try:
        with open(os.path.join(ROOT, path), encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:  # noqa: BLE001
        err(f"{path}: cannot read JSON ({e})")
        return None


folders = sorted(d for d in os.listdir(ROOT) if os.path.isfile(os.path.join(ROOT, d, "app.json")))
listed = load("apps.json") or []

for name in folders:
    if name not in listed:
        err(f"apps.json is missing '{name}' (it has a {name}/app.json)")
for name in listed:
    if name not in folders:
        err(f"apps.json lists '{name}' but {name}/app.json does not exist")

orders = {}
for name in folders:
    app = load(f"{name}/app.json")
    if not isinstance(app, dict):
        continue
    for key in ("name", "tagline", "description"):
        if not app.get(key):
            err(f"{name}/app.json: missing '{key}'")
    if app.get("name") != name:
        err(f"{name}/app.json: name '{app.get('name')}' must match the folder name")
    icon = app.get("icon", "icon.png")
    if not os.path.isfile(os.path.join(ROOT, name, icon)):
        err(f"{name}: icon '{icon}' not found")
    if not os.path.isfile(os.path.join(ROOT, name, "index.html")):
        err(f"{name}: index.html not found")
    for key in ("googlePlay", "webApp"):
        if app.get(key) and not str(app[key]).startswith("https://"):
            err(f"{name}/app.json: '{key}' must be an https:// URL")
    play = str(app.get("googlePlay") or "")
    if play and not play.startswith("https://play.google.com/"):
        err(f"{name}/app.json: 'googlePlay' must be a https://play.google.com/ link")
    if not (app.get("googlePlay") or app.get("webApp") or app.get("downloads")):
        err(f"{name}/app.json: needs at least one of googlePlay, webApp or downloads")
    for d in app.get("downloads", []):
        if not d.get("file") or not d.get("label"):
            err(f"{name}/app.json: every download needs 'label' and 'file'")
    if not os.path.isfile(os.path.join(ROOT, name, "privacy", "index.html")):
        err(f"{name}: privacy/index.html not found (every app needs its own Privacy Policy)")
    if app.get("source") and not str(app["source"]).startswith("https://github.com/"):
        err(f"{name}/app.json: 'source' must be a https://github.com/ link")
    for s_ in app.get("shots", []):
        if not os.path.isfile(os.path.join(ROOT, name, "screens", str(s_.get("file", "")))):
            err(f"{name}: screenshot '{s_.get('file')}' not found in {name}/screens/")
    for f_ in app.get("faq", []):
        if not f_.get("q") or not f_.get("a"):
            err(f"{name}/app.json: every faq entry needs 'q' and 'a'")
    if "order" in app:
        orders.setdefault(app["order"], []).append(name)

for order, names in orders.items():
    if len(names) > 1:
        err(f"duplicate order {order}: {', '.join(names)}")

# every HTML file: local links/assets must exist
for dirpath, dirnames, files in os.walk(ROOT):
    dirnames[:] = [d for d in dirnames if d not in (".git", ".github", "_site", "node_modules")]
    for fn in files:
        if not fn.endswith(".html"):
            continue
        path = os.path.join(dirpath, fn)
        text = open(path, encoding="utf-8").read()
        for ref in re.findall(r'(?:href|src)="([^"#?]+)"', text):
            if re.match(r"^(https?:|mailto:|data:|/|javascript:)", ref):
                continue
            target = os.path.normpath(os.path.join(dirpath, ref))
            if not os.path.exists(target):
                err(f"{os.path.relpath(path, ROOT)}: broken local reference '{ref}'")

if errors:
    print("Site check FAILED:")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print(f"Site check passed: {len(folders)} apps ({', '.join(folders)}).")
