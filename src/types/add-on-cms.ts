import type { ShapedProduct } from "./mews";

export interface AddOnCmsItem {
  id: string;
  name: string;
  itemName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  mewsProductId: string | null;
  imageUrl: string | null;
  /** COW-158 merchandising order; absent keeps the source order. */
  sortOrder?: number | null;
  /** COW-158 request-only quantity contract (never a Mews booking quantity). */
  quantityCap?: number | null;
  enableQuantity?: boolean | null;
  /** Property assignments; absent means tenant-wide. */
  locationIds?: string[];
}

export interface MerchandisedAddOn extends ShapedProduct {
  /** Unique presentation identity. Different CMS cards may share one Mews product. */
  displayId: string;
  cmsItemId: string | null;
  imageUrl: string | null;
  contentSource: "webflow" | "mews";
  /** COW-158 merchandising fields resolved from the canonical extras row. */
  sortOrder?: number | null;
  quantityCap?: number | null;
  enableQuantity?: boolean | null;
  locationIds?: string[];
}
