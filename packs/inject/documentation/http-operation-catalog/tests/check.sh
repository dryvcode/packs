#!/usr/bin/env bash
set -eu
python3 - <<'CHECK'
import json
from pathlib import Path

catalog = json.loads(Path("generated/catalog/catalog.json").read_text())
assert catalog["generatedBy"] == "dryv:inject.documentation.http-operation-catalog"
operations = catalog["operations"]
assert any(op["name"] == "CreateUser" and op["method"] == "POST" for op in operations)
assert all(isinstance(op["inputs"], list) for op in operations)
CHECK
