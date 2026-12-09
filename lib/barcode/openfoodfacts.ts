/**
 * Open Food Facts API v2 istemcisi (sunucu tarafı; SPEC §10.1).
 * `GET https://world.openfoodfacts.org/api/v2/product/{ean}?fields=…`, özel User-Agent
 * (env.offUserAgent — kişisel veri içermez), 4 sn zaman aşımı. Yanıt `parseOffProduct` ile
 * uygulamanın ürün biçimine çevrilir (ad için önce `product_name_tr`).
 */
import { env } from "@/lib/env";
import { isAllowedImageUrl } from "@/lib/sync/protocol";
import { offKcalPerPack } from "./kcal";
import { parseOffQuantity } from "./quantity";
import type { BarcodeProduct } from "./types";

export const OFF_BASE_URL = "https://world.openfoodfacts.org";
export const OFF_TIMEOUT_MS = 4_000;
export const OFF_FIELDS = [
  "code",
  "product_name_tr",
  "product_name",
  "product_name_en",
  "generic_name_tr",
  "generic_name",
  "brands",
  "quantity",
  "product_quantity",
  "product_quantity_unit",
  "image_front_small_url",
  "image_small_url",
  "image_front_url",
  "image_url",
  "categories_tags",
  // Paket kalorisi için (bkz. kcal.ts)
  "nutriments",
  "nutrition_data_per",
  "serving_quantity",
] as const;

export function offProductUrl(ean: string): string {
  return `${OFF_BASE_URL}/api/v2/product/${encodeURIComponent(ean)}?fields=${OFF_FIELDS.join(",")}`;
}

function text(v: unknown, max = 160): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** OFF ürün nesnesini uygulamanın biçimine çevirir; işe yarar bilgi yoksa null. */
export function parseOffProduct(code: string, raw: unknown): BarcodeProduct | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const name =
    text(p.product_name_tr, 120) ??
    text(p.product_name, 120) ??
    text(p.generic_name_tr, 120) ??
    text(p.generic_name, 120) ??
    text(p.product_name_en, 120);
  const brand = text(typeof p.brands === "string" ? p.brands.split(",")[0] : null, 80);
  const quantityText = text(p.quantity, 60);
  const pack = parseOffQuantity(
    quantityText,
    typeof p.product_quantity === "number" || typeof p.product_quantity === "string" ? p.product_quantity : null,
    typeof p.product_quantity_unit === "string" ? p.product_quantity_unit : null,
  );
  const imageUrl =
    [p.image_front_small_url, p.image_small_url, p.image_front_url, p.image_url].find(
      (u): u is string => typeof u === "string" && isAllowedImageUrl(u),
    ) ?? null;
  const categories = Array.isArray(p.categories_tags)
    ? p.categories_tags.filter((c): c is string => typeof c === "string").slice(0, 20)
    : [];
  if (!name && !brand && !pack) return null;
  const kcalPerPack = offKcalPerPack({
    nutriments: p.nutriments,
    nutritionDataPer: p.nutrition_data_per,
    servingQuantity: p.serving_quantity,
    packSize: pack?.packSize,
    packUnit: pack?.packUnit,
  });
  return {
    barcode: code,
    name,
    brand,
    quantityText,
    packSize: pack?.packSize ?? null,
    packUnit: pack?.packUnit ?? null,
    imageUrl,
    categories,
    kcalPerPack,
  };
}

export type OffFetchResult =
  | { status: "found"; product: BarcodeProduct }
  | { status: "not_found" }
  | { status: "error"; error: string };

export interface OffFetchOptions {
  fetchImpl?: typeof fetch;
  userAgent?: string;
  timeoutMs?: number;
}

/** Ürünü Open Food Facts'ten çeker. Ağ hatası/zaman aşımı `error` döner (önbelleğe yazılmamalı). */
export async function fetchOffProduct(ean: string, opts: OffFetchOptions = {}): Promise<OffFetchResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(offProductUrl(ean), {
      headers: { "User-Agent": opts.userAgent ?? env.offUserAgent, Accept: "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? OFF_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    return { status: "error", error: err instanceof Error ? err.name || err.message : "fetch_failed" };
  }
  if (res.status === 404) return { status: "not_found" };
  if (!res.ok) return { status: "error", error: `http_${res.status}` };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { status: "error", error: "invalid_json" };
  }
  const b = (body ?? {}) as { status?: unknown; product?: unknown };
  if (b.status !== 1 && b.status !== "success") return { status: "not_found" };
  const product = parseOffProduct(ean, b.product);
  return product ? { status: "found", product } : { status: "not_found" };
}
