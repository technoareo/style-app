import { Camera, Plus, Search, X } from "lucide-react";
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

type StatusFilter = "all" | "ready" | "review" | "unavailable";
const STATUS_LABEL: Record<StatusFilter, string> = {
  all: "All",
  ready: "Ready",
  review: "Needs review",
  unavailable: "Unavailable",
};
const statusOf = (item: Garment): Exclude<StatusFilter, "all"> =>
  item.available === false
    ? "unavailable"
    : item.reviewed === false
      ? "review"
      : "ready";

export function WardrobeView({
  wardrobe,
  collectionLabel,
  onUpload,
  onAddBlank,
  onEdit,
}: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [category, setCategory] = useState("all");
  const categories = useMemo(
    () => Array.from(new Set(wardrobe.map((g) => g.category))).sort(),
    [wardrobe],
  );
  const counts = useMemo(() => {
    const c = { all: wardrobe.length, ready: 0, review: 0, unavailable: 0 };
    for (const item of wardrobe) c[statusOf(item)] += 1;
    return c;
  }, [wardrobe]);
  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return wardrobe.filter((item) => {
      const matchesText =
        !normalized ||
        [item.name, item.category, item.color, item.brand].some((value) =>
          value.toLowerCase().includes(normalized),
        );
      const matchesStatus = filter === "all" || statusOf(item) === filter;
      const matchesCategory = category === "all" || item.category === category;
      return matchesText && matchesStatus && matchesCategory;
    });
  }, [category, filter, query, wardrobe]);
  const filtering = query.trim() !== "" || filter !== "all" || category !== "all";
  const clear = () => {
    setQuery("");
    setFilter("all");
    setCategory("all");
  };
  return (
    <>
      <div className="page-title">
        <p className="collection-label">{collectionLabel}</p>
        <h1>Your closet</h1>
        <p>
          {wardrobe.length} {wardrobe.length === 1 ? "piece" : "pieces"}
          {counts.review > 0 && (
            <>
              {" "}
              · <b>{counts.review} to review</b>
            </>
          )}
        </p>
      </div>
      <div className="upload-banner">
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
          <Camera size={16} aria-hidden="true" /> Upload photos
        </button>
      </div>
      <div className="closet-tools">
        <label className="closet-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search closet</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, color or brand"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </label>
        <div className="filter-row" role="group" aria-label="Filter closet">
          {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((value) => (
            <button
              key={value}
              aria-pressed={filter === value}
              className={filter === value ? "active" : ""}
              onClick={() => setFilter(value)}
            >
              {STATUS_LABEL[value]}
              <span className="filter-count">{counts[value]}</span>
            </button>
          ))}
        </div>
        {categories.length > 1 && (
          <div className="filter-row" role="group" aria-label="Filter by category">
            {["all", ...categories].map((value) => (
              <button
                key={value}
                aria-pressed={category === value}
                className={category === value ? "active" : ""}
                onClick={() => setCategory(value)}
              >
                {value === "all" ? "Every category" : value}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="result-line" role="status">
        {filtering
          ? `Showing ${visible.length} of ${wardrobe.length}`
          : ""}
        {filtering && (
          <button type="button" className="text-link" onClick={clear}>
            Clear filters
          </button>
        )}
      </p>
      <div className="wardrobe-grid full-grid">
        {visible.map((g) => (
          <WardrobeCard key={g.id} garment={g} onEdit={onEdit} />
        ))}
        {visible.length === 0 && wardrobe.length > 0 && (
          <div className="closet-no-results">
            <b>No pieces match</b>
            <span>Try another search or clear the filters.</span>
          </div>
        )}
        {wardrobe.length === 0 && (
          <div className="closet-no-results">
            <b>Your closet is empty</b>
            <span>Photograph a piece to hang it here.</span>
          </div>
        )}
        <button className="add-card" onClick={onAddBlank}>
          <Plus aria-hidden="true" />
          <b>Add an item manually</b>
          <span>Create a piece and enter its brand and size</span>
        </button>
      </div>
    </>
  );
}
