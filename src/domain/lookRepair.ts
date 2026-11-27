import type { Garment } from "./types";

export function matchingClosetItems(snapshot: Garment, wardrobe: Garment[]): Garment[] {
  return wardrobe.filter((item) =>
    item.name === snapshot.name && item.category === snapshot.category &&
    item.color === snapshot.color && item.brand === snapshot.brand &&
    item.size === snapshot.size && item.image === snapshot.image);
}
