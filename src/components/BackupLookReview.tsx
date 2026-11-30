import { useState } from "react";
import type { backupSchema } from "../domain/backup";
import { matchingClosetItems } from "../domain/lookRepair";
import { Dialog } from "./Dialog";

type Backup = ReturnType<typeof backupSchema.parse>;

export function BackupLookReview({ backup, repeat, onClose, onRestore }: {
  backup: Backup;
  repeat: boolean;
  onClose: () => void;
  onRestore: (backup: Backup) => void;
}) {
  const [choices, setChoices] = useState<Record<string, number>>({});
  const [step, setStep] = useState(0);
  const closet = new Map(backup.wardrobe.map((item) => [item.id, item]));
  const missing = backup.looks.flatMap((look, lookIndex) => look.items.flatMap((item, itemIndex) =>
    closet.has(item.id) ? [] : [{ key: `${lookIndex}:${itemIndex}`, name: look.name, item }]));
  const ready = missing.every(({ key }) => Object.hasOwn(choices, key));
  const current = missing[step];
  return <Dialog title={missing.length ? "Review saved looks before restoring" : "Restore this backup again?"} onClose={onClose}>
    {repeat && <p>You already added this file during this visit. Restoring it again adds another copy of its Closet items and saved looks.</p>}
    {!!missing.length && <p>Some saved pieces are missing their Closet links. Choose a replacement from the backup or leave each piece out. Looks with no pieces left will be skipped.</p>}
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!ready) return;
      const looks = backup.looks.flatMap((look, lookIndex) => {
        const items = look.items.flatMap((item, itemIndex) => {
          if (closet.has(item.id)) return [item];
          const replacement = backup.wardrobe[choices[`${lookIndex}:${itemIndex}`]];
          return replacement ? [replacement] : [];
        });
        return items.length ? [{ ...look, items }] : [];
      });
      onRestore({ ...backup, looks });
    }}>
      {current && (() => {
        const { key, name, item } = current;
        const matches = matchingClosetItems(item, backup.wardrobe);
        const suggested = matches.length === 1 ? matches[0] : undefined;
        return <label key={key}>
          Piece {step + 1} of {missing.length} ·{" "}
          {name} · {item.name}
          <select required value={choices[key] ?? ""} onChange={(event) => {
            const value = event.target.value;
            setChoices((previous) => {
              const next = { ...previous };
              if (value === "") delete next[key];
              else next[key] = Number(value);
              return next;
            });
          }}>
            <option value="">Choose what to do</option>
            <option value={-1}>Leave this piece out</option>
            {backup.wardrobe.map((candidate, index) => <option key={candidate.id} value={index}>
              {candidate.name} · {candidate.category}{candidate === suggested ? " · exact match" : ""}
            </option>)}
          </select>
        </label>;
      })()}
      <div className="modal-actions">
        <button type="button" className="outline-button" onClick={onClose}>Cancel restore</button>
        {step > 0 && <button type="button" className="outline-button" onClick={() => setStep(step - 1)}>Previous piece</button>}
        {step < missing.length - 1
          ? <button type="button" className="primary" disabled={!Object.hasOwn(choices, current.key)}
              onClick={() => setStep(step + 1)}>Next piece</button>
          : <button className="primary" disabled={!ready}>{repeat ? "Restore another copy" : "Restore reviewed backup"}</button>}
      </div>
    </form>
  </Dialog>;
}
