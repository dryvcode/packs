#!/usr/bin/env bash
set -eu
python3 -m compileall -q out
rg -q "from pydantic import JsonValue" out/schemas
rg -q "APIRouter" out/routes
