"""Generate atlasMechanicNodes.json from the published planner's data/skill-trees directory.

Source: https://github.com/wraeclastledger/atlas-planner/commit/3f95910805998e492ee0c5f40f9bc78a0aa731f7
Verify the served SkillTree.json bytes against that build, even for an unchanged version name.
"""

import hashlib
import json
import sys
from pathlib import Path

SOURCE_SHA256 = {
    "3.29.0-atlas": "4d55de4885515adce11f164f054904fabc3fde17999a7c955bc8c26aff42a9a1",
    "3.30.0-atlas": "4e89efb5fbd97f9073b7c0ce78c76be1034fb17d54d0c19549ba5a007a12806d",
}


def mechanic_nodes(tree):
    nodes = tree["nodes"]
    result = {}
    for group in tree["groups"].values():
        members = [nodes[node_id] for node_id in group["nodes"]]
        mastery = next((node for node in members if node.get("isMastery")), None)
        if mastery:
            ids = result.setdefault(mastery["name"], [])
            ids.extend(node["skill"] for node in members if node.get("skill") and not node.get("isMastery"))
    return {title: sorted(ids) for title, ids in sorted(result.items()) if ids}


if __name__ == "__main__":
    source = Path(sys.argv[1])
    output = Path(__file__).resolve().parents[1] / "src/shared/gameData/atlasMechanicNodes.json"
    versions = []
    for version, expected_hash in SOURCE_SHA256.items():
        data = (source / version / "SkillTree.json").read_bytes()
        if hashlib.sha256(data).hexdigest() != expected_hash:
            sys.exit(f"{version}: SkillTree.json differs from the verified planner build")
        groups = mechanic_nodes(json.loads(data))
        entries = [f"    {json.dumps(name)}: {json.dumps(ids)}" for name, ids in groups.items()]
        versions.append(f'  "{version}": {{\n' + ",\n".join(entries) + "\n  }")
    output.write_text("{\n" + ",\n".join(versions) + "\n}\n", encoding="utf-8")
