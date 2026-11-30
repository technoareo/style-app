export type Garment = {
  id: string;
  name: string;
  category: string;
  color: string;
  brand: string;
  size: string;
  /** Emoji placeholder, or an image data URL (becomes a file path after the SQLite migration). */
  image: string;
  sourcePhoto?: string;
  pattern?: string;
  sleeve?: string;
  neckline?: string;
  closure?: string;
  length?: string;
  /** Only a visibly identifiable texture (denim, knit, leather...). Empty/absent = not known. */
  material?: string;
  fit?: "fitted" | "regular" | "relaxed" | "oversized" | "unknown";
  /** Suggestions the user confirmed or edited at review. */
  seasons?: Array<"spring" | "summer" | "autumn" | "winter">;
  occasions?: Array<"everyday" | "work" | "evening" | "active" | "lounge" | "event">;
  formality?: "casual" | "smart" | "formal" | "unknown";
  warmth?: "light" | "medium" | "warm" | "unknown";
  /** Build 2 availability state. `available` remains for backwards compatibility. */
  status?: "available" | "laundry" | "loaned" | "repair" | "archived";
  /** ISO date (YYYY-MM-DD) when a temporarily unavailable item returns. */
  unavailableUntil?: string | null;
  available?: boolean;
  reviewed?: boolean;
  confidence?: number;
  evidence?: string;
  photoHash?: string;
};

export type SavedLook = {
  id: string;
  name: string;
  createdAt: string;
  items: Garment[];
  occasion: string;
  /** The season the user chose when the look was made. Absent = no season was chosen. */
  season?: "spring" | "summer" | "autumn" | "winter";
};

/** Everything stored for one local profile. */
export type Space = {
  name: string;
  wardrobe: Garment[];
  saved: boolean;
  looks?: SavedLook[];
};

/** True when a piece is already out of rotation (flag, laundry, loaned, repair or archived). */
export const isGarmentUnavailable = (g: Pick<Garment, "available" | "status">) =>
  g.available === false || (g.status !== undefined && g.status !== "available");

export type LaundryOutcome = "marked" | "missing" | "unavailable";

export const isPhoto =(image: string) =>
  image.startsWith("data:") || /^\/api\/photos\/[a-zA-Z0-9-]+$/.test(image);
