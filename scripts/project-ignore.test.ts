import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PACKS, SHARED, packIds } from "./lib/repository.ts";

test("every unit pack carries the portable project ignore policy", () => {
  const expected = readFileSync(
    join(SHARED, "templates/project.gitignore"),
    "utf8",
  );
  const units = packIds().filter((id) => id.startsWith("unit/"));
  expect(units.length).toBe(78);
  for (const id of units) {
    expect(readFileSync(join(PACKS, id, "templates/.gitignore"), "utf8")).toBe(
      expected,
    );
  }
});

test("Git excludes credentials and caches but keeps source, examples and lockfiles", () => {
  const cwd = mkdtempSync(join(tmpdir(), "dryv-ignore-"));
  try {
    expect(Bun.spawnSync(["git", "init", "-q"], { cwd }).exitCode).toBe(0);
    writeFileSync(
      join(cwd, ".gitignore"),
      readFileSync(join(SHARED, "templates/project.gitignore")),
    );
    const ignored = [
      ".env",
      "apps/api/.env.production",
      "private.pem",
      "node_modules/x/index.js",
      ".venv/bin/python",
      "dist/main.js",
      "__pycache__/main.pyc",
    ];
    const tracked = [
      ".env.example",
      "apps/api/.env.production.example",
      "bun.lock",
      "package-lock.json",
      "uv.lock",
      "generated/models.ts",
      "database/001-tasks.sql",
    ];
    const result = Bun.spawnSync(
      ["git", "check-ignore", "--no-index", "--stdin"],
      { cwd, stdin: Buffer.from([...ignored, ...tracked].join("\n") + "\n") },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString().trim().split("\n")).toEqual(ignored);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
