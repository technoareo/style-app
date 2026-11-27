import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("the saved-look inventory reports only counts and does not modify its database", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "style-look-audit-"));
  const file = path.join(directory, "app.db");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(directory);
  });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE wardrobe_spaces (data_json TEXT NOT NULL)");
  const item = (id: string, name: string) => ({
    id, name, category: "Tops", color: "Navy", brand: "", size: "", image: "👕",
  });
  const tee = item("owned", "Private tee label");
  const bag = item("bag", "Private duplicate label");
  const insert = db.prepare("INSERT INTO wardrobe_spaces VALUES (?)");
  insert.run(JSON.stringify({
    version: 1,
    name: "Private owner label",
    wardrobe: [tee, bag, { ...bag, id: "duplicate" }],
    looks: [{
      id: "look", name: "Private look label", occasion: "work", createdAt: "2026-01-01T00:00:00.000Z",
      items: [{ ...tee, id: "old-tee" }, { ...bag, id: "old-bag" }, item("old-hat", "Unknown item")],
    }],
  }));
  insert.run("unreadable");
  db.close();
  const before = readFileSync(file);
  const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/audit-saved-look-links.ts", file], {
    encoding: "utf8", timeout: 15000,
  });
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {
    wardrobes: 2, unreadableWardrobes: 1, affectedWardrobes: 1, affectedLooks: 1,
    uniqueMatches: 1, ambiguousMatches: 1, noMatches: 1,
  });
  assert.doesNotMatch(run.stdout + run.stderr, /Private|Unknown item/);
  assert.deepEqual(readFileSync(file), before);
});
