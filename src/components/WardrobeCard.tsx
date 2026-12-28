import { Pencil } from "lucide-react";
import type { Garment } from "../domain/types";
import { GarmentThumb } from "./GarmentThumb";

export function WardrobeCard({
  garment,
  onEdit,
}: {
  garment: Garment;
  onEdit: (g: Garment) => void;
}) {
  const status =
    garment.available === false
      ? "Unavailable"
      : garment.reviewed === false
        ? "Needs review"
        : "Ready";
  return (
    <article className="wardrobe-card">
      <div className="wardrobe-image">
        <span
          className={`status-badge status-${status.toLowerCase().replace(" ", "-")}`}
        >
          {status}
        </span>
        <GarmentThumb garment={garment} />
        <button
          className="edit-fab"
          onClick={() => onEdit({ ...garment })}
          aria-label={`Edit ${garment.name}`}
        >
          <Pencil size={14} />
        </button>
      </div>
      <div className="wardrobe-info">
        <b>{garment.name}</b>
        <span>
          {garment.category}
          {garment.color ? ` · ${garment.color}` : ""}
        </span>
        {(garment.brand || garment.size) && (
          <span className="item-meta">
            {[garment.brand, garment.size && `Size ${garment.size}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {["1", "2", "3", "4"].includes(garment.id) && <span>Sample item</span>}
      </div>
    </article>
  );
}
