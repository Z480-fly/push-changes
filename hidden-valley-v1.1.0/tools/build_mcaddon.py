#!/usr/bin/env python3
"""Check both packs, then zip them into a ready-to-import .mcaddon.

Run from anywhere:  python3 hidden-valley-v1.1.0/tools/build_mcaddon.py
Writes hidden-valley-v1.1.0/Hidden_Valley_v<version>.mcaddon (BP/ and RP/ at the zip root).
The zip is deterministic: same files in, same bytes out.
"""
import json, os, re, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS = ["BP", "RP"]
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")
problems = []


def load(path):
    raw = open(path, "rb").read()
    if raw.startswith(b"\xef\xbb\xbf"):
        problems.append(f"{path}: has a UTF-8 BOM")
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception as e:  # noqa: BLE001
        problems.append(f"{path}: JSON does not parse: {e}")
        return None


def files(pack):
    base = os.path.join(ROOT, pack)
    for dirpath, _, names in os.walk(base):
        for n in sorted(names):
            yield os.path.relpath(os.path.join(dirpath, n), ROOT)


def check():
    manifests = {p: load(os.path.join(ROOT, p, "manifest.json")) for p in PACKS}
    for p in PACKS:
        for f in files(p):
            if f.endswith(".json"):
                load(os.path.join(ROOT, f))
    bp, rp = manifests["BP"], manifests["RP"]
    if not bp or not rp:
        return None
    uuids = [bp["header"]["uuid"], rp["header"]["uuid"]] + [m["uuid"] for m in bp["modules"] + rp["modules"]]
    for u in uuids:
        if not UUID_RE.match(u):
            problems.append(f"not a v4 UUID: {u}")
    if len(set(uuids)) != len(uuids):
        problems.append("UUIDs are not unique")
    version = bp["header"]["version"]
    if rp["header"]["version"] != version:
        problems.append("BP and RP versions differ")
    for m in bp["modules"] + rp["modules"]:
        if m["version"] != version:
            problems.append(f"module {m['uuid']} version {m['version']} != {version}")
    dep_bp = {d["uuid"]: d["version"] for d in bp.get("dependencies", []) if "uuid" in d}
    dep_rp = {d["uuid"]: d["version"] for d in rp.get("dependencies", []) if "uuid" in d}
    if dep_bp.get(rp["header"]["uuid"]) != version:
        problems.append("BP does not depend on this RP version")
    if dep_rp.get(bp["header"]["uuid"]) != version:
        problems.append("RP does not depend on this BP version")
    if bp["header"]["min_engine_version"] != rp["header"]["min_engine_version"]:
        problems.append("min_engine_version differs between packs")
    # Item icons resolve to real textures, and display names have a lang entry.
    atlas = load(os.path.join(ROOT, "RP/textures/item_texture.json")) or {}
    lang = open(os.path.join(ROOT, "RP/texts/en_US.lang"), encoding="utf-8").read()
    for f in files("BP"):
        if f.startswith("BP/items/") and f.endswith(".json"):
            item = (load(os.path.join(ROOT, f)) or {}).get("minecraft:item", {})
            comps = item.get("components", {})
            icon = comps.get("minecraft:icon")
            icon = icon.get("texture") if isinstance(icon, dict) else icon
            tex = atlas.get("texture_data", {}).get(icon, {}).get("textures")
            if not tex:
                problems.append(f"{f}: icon {icon!r} is not in item_texture.json")
            elif not os.path.isfile(os.path.join(ROOT, "RP", tex + ".png")):
                problems.append(f"{f}: texture {tex}.png is missing")
            name = comps.get("minecraft:display_name", {}).get("value", "")
            if name and f"{name}=" not in lang:
                problems.append(f"{f}: display name key {name} is not in en_US.lang")
            off = comps.get("minecraft:allow_off_hand")
            if not (off is True or (isinstance(off, dict) and off.get("value") is True)):
                problems.append(f"{f}: item cannot go in the off hand (minecraft:allow_off_hand)")
    # Scripts parse.
    script = next((m for m in bp["modules"] if m["type"] == "script"), None)
    if script:
        entry = os.path.join(ROOT, "BP", script["entry"])
        if not os.path.isfile(entry):
            problems.append(f"script entry {script['entry']} is missing")
        for f in files("BP"):
            if f.endswith(".js"):
                r = subprocess.run(["node", "--check", os.path.join(ROOT, f)], capture_output=True, text=True)
                if r.returncode:
                    problems.append(f"{f}: {r.stderr.strip().splitlines()[-1]}")
    return version


def build(version):
    out = os.path.join(ROOT, "Hidden_Valley_v{}.{}.{}.mcaddon".format(*version))
    entries = []
    for p in PACKS:
        for f in files(p):
            entries.append(f)
    # Folder entries too (like the 1.0.0 file), each folder listed before its files.
    folders = {os.path.dirname(f) for f in entries}
    for d in list(folders):
        while d:
            folders.add(d)
            d = os.path.dirname(d)
    entries = sorted(entries + [d + "/" for d in folders if d])
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in entries:
            if f.endswith("/"):
                info = zipfile.ZipInfo(f, date_time=(2026, 1, 1, 0, 0, 0))
                info.external_attr = (0o40755 << 16) | 0x10
                z.writestr(info, b"")
                continue
            info = zipfile.ZipInfo(f.replace(os.sep, "/"), date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, open(os.path.join(ROOT, f), "rb").read(), compresslevel=9)
    return out


if __name__ == "__main__":
    v = check()
    if problems:
        print("Problems:\n- " + "\n- ".join(problems))
        sys.exit(1)
    path = build(v)
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()
        if bad:
            sys.exit(f"zip test failed on {bad}")
        n = len(z.namelist())
    print(f"OK: {os.path.relpath(path, os.getcwd())} ({os.path.getsize(path):,} bytes, {n} files)")
