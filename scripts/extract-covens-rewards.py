"""Regenerate the 3.30 catalogue from local copies of PoEDB's Maps_top_tier
and Maps_uber_tier HTML, in that order. Writes JSON to stdout; no network.
"""
import hashlib
import html
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote

reward_lines = {
    "increased Atlas Drops in this Area": "atlasDrops",
    "increased Rarity of Items found in this Area": "rarity",
    "increased Pack size": "pack",
    "more Maps found in Area": "maps",
    "more Threads found in Area": "threads",
    "more Currency found in Area": "currency",
}
rows = []
sources = {}
for pool, filename in zip(("top", "uber"), sys.argv[1:], strict=True):
    data = Path(filename).read_bytes()
    page = data.decode("utf-8")
    table = json.loads(re.search(r"new ModsView\((.*)\);", page)[1])["normal"]
    sources[f"https://poedb.tw/us/Maps_{pool}_tier"] = hashlib.sha256(data).hexdigest()
    for entry in table:
        stats, rewards = [], {}
        for line in re.split(r"<br\s*/?>|\n", entry["str"], flags=re.I):
            value = html.unescape(re.sub("<[^>]+>", "", line)).strip().replace("—", "-")
            if not value:
                continue
            match = re.fullmatch(r"(\d+)% (.+)", value)
            if match and match[2] in reward_lines:
                rewards[reward_lines[match[2]]] = int(match[1])
            else:
                stats.append(value)
        if not stats or not {"atlasDrops", "rarity", "pack"} <= rewards.keys():
            raise ValueError(f"Incomplete reward record: {entry['Name']}")
        rows.append(dict(pool=pool, id=unquote(entry["hover"]).split("/")[-1],
                         name=entry["Name"], side={"1":"Prefix", "2":"Suffix"}[entry["ModGenerationTypeID"]],
                         stats=stats, rewards=rewards))
if len({row["id"] for row in rows}) != len(rows):
    raise ValueError("Duplicate mod identifier")
print('{\n  "league": "Covens 3.30",\n  "sources": ' + json.dumps(sources, indent=2) + ',\n  "mods": [')
print(",\n".join("    " + json.dumps(row, ensure_ascii=True) for row in rows))
print("  ]\n}")
