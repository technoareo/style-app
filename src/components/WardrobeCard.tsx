import { Pencil } from "lucide-react";
import type { Garment } from "../domain/types";
import { GarmentThumb } from "./GarmentThumb";

/**
 * Build 022: the whole card is one large tap target that opens the item. The status badge only appears when the
 * item needs something (review, or marked unavailable), so a tidy closet reads calmly; brand and size show only
 * when they are set.
 */
export function WardrobeCard({
  garment,
  onEdit,
}: {
  garment: Garment;
  onEdit: (g: Garment) => void;
}) {
  const status = garment.available === false
    ? "Unavailable"
    : garment.reviewed === false
      ? "Needs review"
      : "Ready";
  const meta = [garment.brand, garment.size ? `Size ${garment.size}` : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="wardrobe-card">
      <button
        type="button"
        className="wardrobe-card-button"
        onClick={() => onEdit({ ...garment })}
        aria-label={`Edit ${garment.name}`}
      >
        <div className="wardrobe-image">
          {status !== "Ready" && (
            <span className={`status-badge status-${status.toLowerCase().replace(" ", "-")}`}>{status}</span>
          )}
          <GarmentThumb garment={garment} />
          <span className="edit-fab" aria-hidden="true">
            <Pencil size={14} />
          </span>
        </div>
        <div className="wardrobe-info">
          <b>{garment.name}</b>
          <span>
            {garment.category}
            {garment.color ? ` · ${garment.color}` : ""}
          </span>
          {meta && <span className="item-meta">{meta}</span>}
          {["1", "2", "3", "4"].includes(garment.id) && <span className="sample-tag">Sample item</span>}
        </div>
      </button>
    </article>
  );
}
