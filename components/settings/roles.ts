import type { roleLabel } from "@/lib/i18n/tr";

export type RoleKey = keyof typeof roleLabel;

/** Rollerin kısa açıklaması (üyeler sayfası ve davet sayfası) */
export const ROLE_DESCRIPTION: Record<RoleKey, string> = {
  owner: "Her şeyi düzenler; üyeleri ve davetleri yönetir, haneyi silebilir.",
  editor: "Stok, plan, konum ve ayarları düzenler.",
  viewer: "Yalnızca görür; kendi bildirim ayarlarını seçer.",
};
