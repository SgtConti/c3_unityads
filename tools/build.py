#!/usr/bin/env python3
"""Check that the addon and the Cordova plugin agree with each other, then write dist/*.c3addon."""
import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ADDON = ROOT / "addon"
CORDOVA = ROOT / "cordova-plugin"
errors = []


def check(ok, message):
    if not ok:
        errors.append(message)


def same(what, a, b):
    check(set(a) == set(b), f"{what} differ: {sorted(set(a) ^ set(b))}")


addon = json.loads((ADDON / "addon.json").read_text())
aces = json.loads((ADDON / "aces.json").read_text())
lang = json.loads((ADDON / "lang/en-US.json").read_text())["text"]["plugins"][addon["id"].lower()]
plugin_js = (ADDON / "plugin.js").read_text()

# Files
on_disk = [p.relative_to(ADDON).as_posix() for p in ADDON.rglob("*") if p.is_file()]
same("addon.json file-list and the files in addon/", addon["file-list"], on_disk)

# Strings
same("ACE categories and their strings", aces, lang["aceCategories"])
same("properties and their strings", re.findall(r'PluginProperty\("\w+", "([\w-]+)"', plugin_js), lang["properties"])
for kind in ("conditions", "actions", "expressions"):
    items = [item for category in aces.values() for item in category[kind]]
    ids = [item["id"] for item in items]
    check(len(ids) == len(set(ids)), f"duplicate {kind} IDs")
    same(f"{kind} and their strings", ids, lang[kind])
    for item in items:
        strings = lang[kind].get(item["id"], {})
        params = item.get("params", [])
        same(f"{item['id']} parameters and their strings", [p["id"] for p in params], strings.get("params", {}))
        for number in re.findall(r"\{(\d+)\}", strings.get("display-text", "")):
            check(int(number) < len(params), f"{item['id']} display text uses missing parameter {number}")
        for p in params:
            if "items" in p:
                same(f"{item['id']}/{p['id']} items and their strings", p["items"], strings["params"][p["id"]]["items"])
        if kind == "expressions":
            check(strings.get("translated-name") == item["expressionName"], f"{item['id']} translated-name")

# Versions and IDs shared with the Cordova plugin
package = json.loads((CORDOVA / "package.json").read_text())
plugin_xml = ET.parse(CORDOVA / "plugin.xml").getroot()
reference = dict(re.findall(r'^\t\t\t(id|version): "([^"]+)"', plugin_js, re.M))
check(package["name"] == plugin_xml.get("id") == reference["id"], "Cordova plugin IDs differ")
check(package["version"] == plugin_xml.get("version") == reference["version"], "Cordova plugin versions differ")
check(f'"{addon["id"]}"' in plugin_js, "plugin.js and addon.json IDs differ")

if errors:
    sys.exit("\n".join(errors))

out = ROOT / "dist" / f"{addon['id']}-{addon['version']}.c3addon"
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for name in addon["file-list"]:
        z.write(ADDON / name, name)
print(out.relative_to(ROOT))
