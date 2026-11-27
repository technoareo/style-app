import { DatabaseSync } from "node:sqlite";
import { backupSchema } from "../src/domain/backup";
import { matchingClosetItems } from "../src/domain/lookRepair";

const [databaseFile, ...extra] = process.argv.slice(2);
if (!databaseFile || extra.length) {
  console.error("Usage: tsx scripts/audit-saved-look-links.ts <app.db>");
  process.exitCode = 2;
} else {
  try {
    const db = new DatabaseSync(databaseFile, { readOnly: true, timeout: 1000 });
    try {
      const counts = {
        wardrobes: 0, unreadableWardrobes: 0, affectedWardrobes: 0, affectedLooks: 0,
        uniqueMatches: 0, ambiguousMatches: 0, noMatches: 0,
      };
      for (const row of db.prepare("SELECT data_json FROM wardrobe_spaces").iterate()) {
        counts.wardrobes += 1;
        let backup: ReturnType<typeof backupSchema.parse>;
        try {
          backup = backupSchema.parse(JSON.parse(String(row.data_json)));
        } catch {
          counts.unreadableWardrobes += 1;
          continue;
        }
        const closetIds = new Set(backup.wardrobe.map(({ id }) => id));
        let affected = false;
        for (const look of backup.looks) {
          const unlinked = look.items.filter(({ id }) => !closetIds.has(id));
          if (!unlinked.length) continue;
          affected = true;
          counts.affectedLooks += 1;
          for (const item of unlinked) {
            const matches = matchingClosetItems(item, backup.wardrobe).length;
            if (matches === 1) counts.uniqueMatches += 1;
            else if (matches > 1) counts.ambiguousMatches += 1;
            else counts.noMatches += 1;
          }
        }
        if (affected) counts.affectedWardrobes += 1;
      }
      console.log(JSON.stringify(counts));
      if (counts.unreadableWardrobes) process.exitCode = 1;
    } finally {
      db.close();
    }
  } catch {
    console.error("The saved-look audit could not read the database.");
    process.exitCode = 1;
  }
}
