import { Heart, Trash2 } from "lucide-react";
import type { SavedLook } from "../domain/types";
import { GarmentThumb } from "./GarmentThumb";

/** Build 022: saved looks as compact cards: the pieces side by side, the plan underneath, remove as a quiet action. */
export function SavedView({
  looks,
  onRemove,
  onExplore,
}: {
  looks: SavedLook[];
  onRemove: (id: string) => void;
  onExplore: () => void;
}) {
  return (
    <div className="page-title saved-page">
      <span className="eyebrow">YOUR PERSONAL EDIT</span>
      <h1>Saved looks</h1>
      <p>Keep a snapshot of a combination you love.</p>
      {!looks.length ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <Heart size={22} />
          </span>
          <h2>Your favorites belong here.</h2>
          <p>Build a look and save it for another day.</p>
          <button className="primary" onClick={onExplore}>
            Explore today’s look
          </button>
        </div>
      ) : (
        <div className="saved-list">
          {looks.map((look) => (
            <article className="outfit-panel saved-look" key={look.id}>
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
              <div className="outfit-top">
                <div>
                  <h2>{look.name}</h2>
                  <p>
                    {new Date(look.createdAt).toLocaleDateString()} ·{" "}
                    {look.occasion}
                    {look.season ? ` · ${look.season}` : ""}
                  </p>
                </div>
                <button
                  className="danger-button quiet"
                  onClick={() => onRemove(look.id)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Remove saved look
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
