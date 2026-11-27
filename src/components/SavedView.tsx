import { useState } from "react";
import { OCCASIONS } from "../domain/analysis";
import { categorySlot } from "../domain/outfit";
import type { Garment, SavedLook } from "../domain/types";
import { Dialog } from "./Dialog";
import { GarmentThumb } from "./GarmentThumb";
export function SavedView({
  looks,
  wardrobe,
  onCreate,
  onUpdate,
  onRemove,
  onExplore,
}: {
  looks: SavedLook[];
  wardrobe: Garment[];
  onCreate: (items: Garment[], name: string, occasion: string) => void;
  onUpdate: (id: string, items: Garment[], name: string, occasion: string) => void;
  onRemove: (id: string) => void;
  onExplore: () => void;
}) {
  const [editing, setEditing] = useState<SavedLook | "new" | null>(null);
  const ownedById = new Map(wardrobe.map((item) => [item.id, item]));
  return (
    <div className="page-title">
      <h1>Saved looks</h1>
      <p>Keep a snapshot of a combination you love.</p>
      {!!wardrobe.length && <button className="primary" onClick={() => setEditing("new")}>Create a look</button>}
      {!looks.length ? (
        <div className="empty-state">
          <h2>Your favorites belong here.</h2>
          <p>Build a look and save it for another day.</p>
          <button className="primary" onClick={onExplore}>
            Explore today’s look
          </button>
        </div>
      ) : (
        looks.map((look) => {
          const current = look.items.map((item) => ownedById.get(item.id));
          const missing = current.filter((item) => !item).length;
          const unavailable = current.filter((item) => item?.available === false).length;
          const slots = new Set(current.flatMap((item) =>
            item && item.available !== false && item.reviewed !== false ? [categorySlot(item.category)] : []));
          const hasBase = slots.has("onepiece") || (slots.has("top") && slots.has("bottom"));
          const incomplete = missing > 0 || unavailable > 0 || !hasBase || !slots.has("shoes");
          return (
            <article className="outfit-panel saved-look" key={look.id}>
              <div className="outfit-top">
                <div>
                  <h2>{look.name}</h2>
                  <p>
                    {new Date(look.createdAt).toLocaleDateString()} ·{" "}
                    {look.occasion}
                    {look.season ? ` · ${look.season}` : ""}
                  </p>
                </div>
                <div className="saved-look-actions">
                  <button className="outline-button" onClick={() => setEditing(look)}>Edit look</button>
                  <button className="danger-button" onClick={() => onRemove(look.id)}>Remove saved look</button>
                </div>
              </div>
              {incomplete && (
                <p className="context-hint">
                  <strong>Incomplete look.</strong>{" "}
                  {missing > 0
                    ? `${missing} saved ${missing === 1 ? "piece is" : "pieces are"} missing from your Closet. Edit the look to replace ${missing === 1 ? "it" : "them"}.`
                    : unavailable > 0
                      ? "Some pieces are marked unavailable in your Closet."
                      : "Choose an available top and bottom or a one-piece outfit, plus shoes."}
                </p>
              )}
              <div className="look-items">
                {look.items.map((g) => (
                  <div className="look-item" key={g.id}>
                    <div className="item-visual">
                      <GarmentThumb garment={g} />
                    </div>
                    <b>{g.name}</b>
                  </div>
                ))}
              </div>
            </article>
          );
        })
      )}
      {editing && <LookEditor
        look={editing === "new" ? undefined : editing}
        wardrobe={wardrobe}
        onClose={() => setEditing(null)}
        onSave={(items, name, occasion) => {
          if (editing === "new") onCreate(items, name, occasion);
          else onUpdate(editing.id, items, name, occasion);
          setEditing(null);
        }}
      />}
    </div>
  );
}

function LookEditor({ look, wardrobe, onClose, onSave }: {
  look?: SavedLook;
  wardrobe: Garment[];
  onClose: () => void;
  onSave: (items: Garment[], name: string, occasion: string) => void;
}) {
  const [name, setName] = useState(look?.name ?? "");
  const [occasion, setOccasion] = useState(look?.occasion || "everyday");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(() => look?.items.map(({ id }) => id) ?? []);
  const ownedById = new Map(wardrobe.map((item) => [item.id, item]));
  const items = [...new Set(selected)].flatMap((id) => {
    const item = ownedById.get(id);
    return item ? [item] : [];
  });
  const visible = wardrobe.filter((item) =>
    `${item.name} ${item.category} ${item.color}`.toLowerCase().includes(query.trim().toLowerCase()));
  const occasions = [...new Set<string>([...OCCASIONS, look?.occasion || "everyday"])];
  const unresolved = look?.items.filter((item) => selected.includes(item.id) && !ownedById.has(item.id)) ?? [];
  const canSave = !!name.trim() && items.length > 0 && items.length <= 10 && !unresolved.length;
  return <Dialog title={look ? "Edit saved look" : "Create a look"} onClose={onClose}>
    <form className="look-editor" onSubmit={(event) => {
      event.preventDefault();
      if (canSave) onSave(items, name.trim(), occasion);
    }}>
      <label>Look name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Occasion<select value={occasion} onChange={(event) => setOccasion(event.target.value)}>
        {occasions.map((value) => <option key={value}>{value}</option>)}
      </select></label>
      {!!unresolved.length && <fieldset>
        <legend>Pieces to review</legend>
        {unresolved.map((snapshot) => {
          const matches = wardrobe.filter((item) =>
            item.name === snapshot.name && item.category === snapshot.category &&
            item.color === snapshot.color && item.brand === snapshot.brand &&
            item.size === snapshot.size && item.image === snapshot.image);
          const match = matches.length === 1 ? matches[0] : undefined;
          const resolve = (replacement?: string) => {
            setSelected((previous) => previous.flatMap((id) =>
              id !== snapshot.id ? [id] : replacement ? [replacement] : []));
          };
          return <div key={snapshot.id}>
            <p>{snapshot.name} is missing its Closet link.</p>
            <div className="saved-look-actions">
              {match && <button type="button" className="outline-button"
                disabled={items.length >= 10 && !selected.includes(match.id)}
                onClick={() => resolve(match.id)}>Use Closet match for {snapshot.name}</button>}
              <button type="button" className="outline-button"
                onClick={() => resolve()}>Leave out {snapshot.name}</button>
            </div>
          </div>;
        })}
      </fieldset>}
      <label>Find Closet items<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <fieldset>
        <legend>Choose Closet items ({items.length}/10)</legend>
        <div className="look-editor-items">
          {visible.map((item) => {
            const checked = selected.includes(item.id);
            return <label key={item.id}>
              <input type="checkbox" checked={checked} disabled={!checked && items.length >= 10}
                onChange={(event) => {
                  const include = event.target.checked;
                  setSelected((previous) => include ? [...previous, item.id] : previous.filter((id) => id !== item.id));
                }} />
              {item.name}{item.available === false && " · Unavailable"}
            </label>;
          })}
          {!visible.length && <p>No Closet items match.</p>}
        </div>
      </fieldset>
      <button className="primary" disabled={!canSave}>Save look</button>
    </form>
  </Dialog>;
}
