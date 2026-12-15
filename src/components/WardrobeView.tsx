import { Camera, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Garment } from "../domain/types";
import { WardrobeCard } from "./WardrobeCard";

type Props = {
  wardrobe: Garment[];
  collectionLabel: string;
  onUpload: () => void;
  onAddBlank: () => void;
  onEdit: (g: Garment) => void;
};

const FILTERS = ["all", "ready", "review", "unavailable"] as const;
type Filter = (typeof FILTERS)[number];

/**
 * Build 022: search and filter chips stay pinned under the title while scrolling, the upload guidance is one compact
 * card, and each filter chip shows how many pieces it holds so an empty filter is never a surprise.
 */
export function WardrobeView({
  wardrobe,
  collectionLabel,
  onUpload,
  onAddBlank,
  onEdit,
}: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const matches = (item: Garment, value: Filter) =>
    value === "all" ||
    (value === "ready" && item.available !== false && item.reviewed !== false) ||
    (value === "review" && item.reviewed === false) ||
    (value === "unavailable" && item.available === false);
  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return wardrobe.filter((item) => {
      const matchesText = !normalized || [item.name, item.category, item.color, item.brand]
        .some((value) => value.toLowerCase().includes(normalized));
      return matchesText && matches(item, filter);
    });
  }, [filter, query, wardrobe]);
  return (
    <>
      <div className="page-title">
        <span className="eyebrow">{collectionLabel}</span>
        <h1>Your closet</h1>
        <p>
          {wardrobe.length} {wardrobe.length === 1 ? "piece" : "pieces"}, ready for better everyday decisions.
        </p>
      </div>
      <div className="upload-banner">
        <span className="upload-banner-icon" aria-hidden="true">
          <Camera size={20} />
        </span>
        <div>
          <b>Upload a photo of each clothing item</b>
          <p>
            Use exactly one clothing item per photo. Local AI proposes its
            details, and you review and correct them.
          </p>
          <small>
            JPEG, PNG or WebP · Up to 6 MB · One item, fully visible, in good
            light.
          </small>
        </div>
        <button className="primary" onClick={onUpload}>
          Upload photos
        </button>
      </div>
      <div className="closet-tools">
        <label className="closet-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search closet</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pieces" />
        </label>
        <div className="filter-row chip-row" role="group" aria-label="Filter closet">
          {FILTERS.map((value) => {
            const count = wardrobe.filter((item) => matches(item, value)).length;
            return (
              <button
                key={value}
                type="button"
                className={`chip ${filter === value ? "active" : ""}`}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === "all" ? "All" : value === "review" ? "Needs review" : value[0].toUpperCase() + value.slice(1)}
                <span className="chip-count" aria-hidden="true">{count}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="wardrobe-grid full-grid">
        {visible.map((g) => (
          <WardrobeCard key={g.id} garment={g} onEdit={onEdit} />
        ))}
        {visible.length === 0 && wardrobe.length > 0 && (
          <div className="closet-no-results">
            <b>No pieces match</b>
            <span>Try another search or clear the filter.</span>
          </div>
        )}
        <button className="add-card" onClick={onAddBlank}>
          <Plus />
          <b>Add an item manually</b>
          <span>Create a piece and enter its brand and size</span>
        </button>
      </div>
    </>
  );
}
