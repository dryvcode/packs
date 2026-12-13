#!/usr/bin/env bash
set -eu
python3 -m compileall -q out
rg -q "from sample.schemas" out/tests/schemas
rg -q "from sample.routes" out/tests/routes
