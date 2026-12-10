#!/usr/bin/env bash
# Plan real migrations with the Engine and render them with the Jinja server.
# Needs a Dryv source checkout: set DRYV_SOURCE, or keep `dryv` beside this repository.
set -euo pipefail
tests="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$tests" && git rev-parse --show-toplevel)"
dryv="${DRYV_SOURCE:-$repo/../dryv}"
if [ ! -d "$dryv/source/engine" ]; then
  echo "Dryv source not found at $dryv; set DRYV_SOURCE" >&2
  exit 1
fi
export DRYV_SOURCE="$(cd "$dryv" && pwd)"
export PYTHONPATH="$DRYV_SOURCE/source/engine/python/engine/src"

run() {
  uv run --quiet --project "$DRYV_SOURCE/source/plugins/templating/jinja" python "$tests/$1.py"
}

run check
run partitioning >/dev/null
run comments <<<'{"database":"proof"}' >/dev/null
run integrity <<<'{"database":"proof"}' >/dev/null
echo "postgres-migrations: all four proofs passed"
