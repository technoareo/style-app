import { Ban, Check, Eye, Pencil } from "lucide-react";
import type { Garment } from "../domain/types";
import { GarmentThumb } from "./GarmentThumb";

const STATUS = {
  Ready: { Icon: Check, hint: "Ready to style" },
  "Needs review": { Icon: Eye, hint: "Check its details" },
  Unavailable: { Icon: Ban, hint: "Not in rotation" },
} as const;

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
  const { Icon } = STATUS[status];
  const fabric = garment.category.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <article
      className={`wardrobe-card fabric-${fabric}`}
      data-status={status.toLowerCase().replace(" ", "-")}
    >
      <div className="wardrobe-image">
        <GarmentThumb garment={garment} />
        <span
          className={`status-badge status-${status.toLowerCase().replace(" ", "-")}`}
        >
          <Icon size={12} aria-hidden="true" />
          {status}
        </span>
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
      <button
        className="edit-fab"
        onClick={() => onEdit({ ...garment })}
        aria-label={`Edit ${garment.name}`}
      >
        <Pencil size={15} aria-hidden="true" />
        <span className="edit-fab-text" aria-hidden="true">
          Edit
        </span>
      </button>
    </article>
  );
}
