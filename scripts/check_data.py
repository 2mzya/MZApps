#!/usr/bin/env python3
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "MZIslamic", "data")


def sha12(path):
    with open(path, "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:12]


def check():
    errors = []
    err = errors.append

    def load(rel):
        try:
            with open(os.path.join(DATA, rel), encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            err(f"{rel}: cannot read JSON ({e})")
            return None

    root_files = sorted(
        name for name in os.listdir(DATA) if os.path.isfile(os.path.join(DATA, name))
    )
    if root_files != ["index.json", "manifest.json"]:
        err(f"data root must contain only index.json and manifest.json, found {root_files}")
    if os.path.isdir(os.path.join(DATA, "gates")):
        err("data/gates must not exist; stories, sunan and culture are canonical")

    all_files = set()
    for dirpath, _, files in os.walk(DATA):
        for name in files:
            all_files.add(os.path.relpath(os.path.join(dirpath, name), DATA).replace(os.sep, "/"))

    for rel in sorted(all_files):
        if rel.endswith(".json"):
            load(rel)

    manifest = load("manifest.json") or {}
    expected_manifest = all_files - {"index.json", "manifest.json"}
    if set(manifest) != expected_manifest:
        err(
            "manifest coverage mismatch: "
            f"missing={sorted(expected_manifest - set(manifest))[:10]} "
            f"extra={sorted(set(manifest) - expected_manifest)[:10]}"
        )
    for rel, value in manifest.items():
        path = os.path.join(DATA, rel)
        if os.path.isfile(path) and sha12(path) != value:
            err(f"manifest hash mismatch: {rel}")

    index = load("index.json") or {}
    for kind in ("stories", "sunan", "culture"):
        for gate in index.get(kind, []):
            rel = f"{kind}/{gate['id'].split('-', 1)[1]}.json"
            if rel not in all_files:
                err(f"index gate file missing: {rel}")
                continue
            if sha12(os.path.join(DATA, rel)) != gate.get("v"):
                err(f"index gate hash mismatch: {rel}")
            entries = load(rel)
            if isinstance(entries, list) and len(entries) != len(gate.get("t", [])):
                err(f"index gate title count mismatch: {rel}")
    if os.path.isdir(os.path.join(DATA, "asma")):
        err("data/asma must not exist; the Names of Allah live in culture/asma.json inside the Islam and faith gate")
    asma = load("culture/asma.json") or []
    if not isinstance(asma, list) or not asma:
        err("culture/asma.json must be a non-empty list")
    elif len({x.get("ar") for x in asma}) != len(asma):
        err("culture/asma.json names must be unique")
    else:
        for x in asma:
            if not all(x.get(f) for f in ("ar", "tr", "m", "en")):
                err(f"culture/asma.json entry missing a field: {x.get('ar')}")
    for key, rel in (
        ("daily", "hadith/daily.json"),
        ("archive", "haramain/archive.json"),
        ("live", "haramain/live.json"),
        ("manasik", "journey/manasik.json"),
    ):
        if index.get(key) != sha12(os.path.join(DATA, rel)):
            err(f"index {key} hash mismatch: {rel}")

    source = load("quran/source.json") or {}
    for field in ("version", "glyphVersion", "officialUrl", "chaptersUrl", "versesUrlTemplate", "translationUrl", "fontUrlTemplate", "bsmlFontUrl"):
        if not source.get(field):
            err(f"quran source missing field: {field}")
    if "{chapter}" not in source.get("versesUrlTemplate", ""):
        err("quran source versesUrlTemplate must contain {chapter}")
    if "{page}" not in source.get("fontUrlTemplate", "") and "{page3}" not in source.get("fontUrlTemplate", ""):
        err("quran source fontUrlTemplate must contain {page} or {page3}")
    for rel in ("quran/text.json", "quran/en.json", "quran/meta.json", "quran/layout.json", "quran/fonts"):
        if os.path.exists(os.path.join(DATA, rel)):
            err(f"quran files must come from the official source, not the site: {rel}")

    seen_ids = {}
    for section in ("azkar", "duas", "hadith"):
        categories = load(f"{section}/index.json") or []
        for category in categories:
            rel = f"{section}/{category}.json"
            data = load(rel)
            if not isinstance(data, dict):
                continue
            if data.get("id") != category:
                err(f"{rel}: category id does not match file name")
            for item in data.get("items", []):
                item_id = item.get("id")
                if not item_id:
                    err(f"{rel}: item without id")
                elif item_id in seen_ids:
                    err(f"duplicate content id {item_id}: {seen_ids[item_id]} and {rel}")
                else:
                    seen_ids[item_id] = rel
                if not item.get("s"):
                    err(f"{rel}:{item_id}: missing source")
                if not item.get("refs") and not item.get("t"):
                    err(f"{rel}:{item_id}: missing text and Quran reference")
                if not item.get("refs") and not item.get("en"):
                    err(f"{rel}:{item_id}: missing English translation")
                for ref in item.get("refs") or []:
                    if (
                        len(ref) != 3
                        or not 1 <= ref[0] <= 114
                        or not 1 <= ref[1] <= ref[2] <= 286
                    ):
                        err(f"{rel}:{item_id}: invalid Quran reference {ref}")

    live = load("haramain/live.json") or []
    if len({s.get("id") for s in live}) != len(live):
        err("haramain live stream ids must be unique")
    if len({s.get("url") for s in live}) != len(live):
        err("haramain live stream urls must be unique")
    for stream in live:
        if stream.get("place") not in ("makkah", "madinah", "other"):
            err(f"haramain live stream has invalid place: {stream.get('id')}")
        if not str(stream.get("url", "")).startswith("https://"):
            err(f"haramain live stream url must use https: {stream.get('id')}")

    archive = load("haramain/archive.json") or {}
    if archive.get("sections"):
        err("haramain archive must not contain lesson/page link sections; video and audio items only")
    types = {x.get("ar") for x in archive.get("types", [])}
    if types & {"درس", "محاضرة"}:
        err("haramain archive classifications must not include lessons or lectures")
    places = {x.get("ar") for x in archive.get("places", [])}
    archive_ids = []
    archive_urls = []
    playable = {
        "video": re.compile(r"(youtube\.com/watch\?|youtu\.be/|\.(mp4|webm|mov|m4v)(\?|$))"),
        "audio": re.compile(r"(youtube\.com/watch\?|youtu\.be/|\.(mp3|m4a|ogg|oga|wav|aac)(\?|$))"),
    }
    for entry in archive.get("items", []):
        archive_ids.append(entry.get("id"))
        archive_urls.append(entry.get("url"))
        url = str(entry.get("url", ""))
        if not url.startswith("https://"):
            err(f"haramain archive url must use https: {entry.get('id')}")
        if entry.get("type") not in types:
            err(f"haramain archive item has unknown classification: {entry.get('id')}")
        if entry.get("place") not in places:
            err(f"haramain archive item has unknown place: {entry.get('id')}")
        media = entry.get("media")
        if media not in playable:
            err(f"haramain archive item has invalid media: {entry.get('id')}")
        elif not playable[media].search(url):
            err(f"haramain archive item is not playable in app ({media}): {entry.get('id')}")
        if "درس" in str(entry.get("title", "")) and entry.get("type") in ("درس", "محاضرة"):
            err(f"haramain archive lesson link must be removed: {entry.get('id')}")
        date = entry.get("date") or ""
        if date and not re.fullmatch(r"\d{4}(-\d{2}-\d{2})?", date):
            err(f"haramain archive item has invalid date: {entry.get('id')}")
    used_types = {entry.get("type") for entry in archive.get("items", [])}
    if types - used_types:
        err(f"haramain archive has unused classifications: {sorted(types - used_types)}")
    used_places = {entry.get("place") for entry in archive.get("items", [])}
    if places - used_places:
        err(f"haramain archive has unused places: {sorted(places - used_places)}")
    if len(set(archive_ids)) != len(archive_ids):
        err("haramain archive ids must be unique")
    if len(set(archive_urls)) != len(archive_urls):
        err("haramain archive urls must be unique")

    manasik = load("journey/manasik.json") or {}
    expected_stages = {
        "umrah": ["ihram", "tawaf", "sai", "halq"],
        "hajj": ["ihram", "tawaf", "sai", "mina", "arafah", "muzdalifah", "rami", "nahr", "ifadah", "tashreeq", "wada"],
    }
    if set(manasik) != set(expected_stages):
        err(f"journey/manasik.json modes must be {sorted(expected_stages)}, found {sorted(manasik)}")
    for mode, stage_ids in expected_stages.items():
        stages = manasik.get(mode) or []
        if [stage.get("id") for stage in stages] != stage_ids:
            err(f"journey/manasik.json {mode} stage ids must be {stage_ids}")
        if len({stage.get("id") for stage in stages}) != len(stages):
            err(f"journey/manasik.json {mode} stage ids must be unique")
        for stage in stages:
            label = f"journey/manasik.json {mode}:{stage.get('id')}"
            for field in ("ar", "en", "duaAr", "duaEn"):
                if not stage.get(field):
                    err(f"{label} missing {field}")
            if not stage.get("checks"):
                err(f"{label} must have a non-empty checklist")
            for check in stage.get("checks") or []:
                if not check.get("ar") or not check.get("en"):
                    err(f"{label} checklist item needs ar and en")
            if not stage.get("refs"):
                err(f"{label} must have at least one reference")
            for ref in stage.get("refs") or []:
                if not ref.get("ar") or not ref.get("en"):
                    err(f"{label} reference needs ar and en")
                if ref.get("url") and not str(ref["url"]).startswith("https://"):
                    err(f"{label} reference url must use https")

    riwayat = load("quran/riwayat/index.json") or {}
    ritems = riwayat.get("items", []) if isinstance(riwayat, dict) else []
    if len(ritems) < 7:
        err("quran/riwayat/index.json must list at least 7 riwayat")
    if len({x.get("id") for x in ritems}) != len(ritems):
        err("riwayat ids must be unique")
    for x in ritems:
        if x.get("id") == "hafs":
            err("riwayat catalog must not duplicate default Hafs")
        for key in ("ar", "en", "imamAr", "imamEn", "type", "textUrl", "fontUrl", "source"):
            if not x.get(key):
                err(f"riwayat {x.get('id')} missing {key}")
        for key in ("textUrl", "fontUrl"):
            if not str(x.get(key, "")).startswith("https://"):
                err(f"riwayat {x.get('id')} {key} must be https")
        for key, value in x.items():
            if "pdf" in key.lower() or (isinstance(value, str) and ".pdf" in value.lower()):
                err(f"riwayat {x.get('id')} must not contain PDF links: {key}")

    tafsir = load("quran/tafsir/index.json") or {}
    titems = tafsir.get("items", []) if isinstance(tafsir, dict) else []
    if len(titems) < 9:
        err("quran/tafsir/index.json must list at least 9 tafsirs")
    if len({x.get("id") for x in titems}) != len(titems):
        err("tafsir ids must be unique")
    for x in titems:
        for key in ("id", "apiId", "ar", "en", "authorAr", "authorEn", "language", "source"):
            if not x.get(key):
                err(f"tafsir {x.get('id')} missing {key}")

    return errors


if __name__ == "__main__":
    found = check()
    if found:
        print("Data check FAILED:")
        for message in found:
            print(" -", message)
        sys.exit(1)
    print("Data check passed: MZIslamic canonical folders, manifest and index hashes.")
