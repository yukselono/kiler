/**
 * Web Push abonelikleri ve gönderim (veritabanı katmanı). Şifreleme ve HTTP: lib/push.
 *
 * - Abonelik cihaz (tarayıcı) başınadır; aynı uç nokta başka hesapla yeniden kaydedilirse o hesaba geçer.
 * - Gönderimde 404/410 → abonelik silinir; diğer hatalarda `failure_count` artar, başarıda sıfırlanır.
 * - Günlüğe uç nokta, anahtar ya da kişisel veri yazılmaz.
 */
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { AlertRow } from "@/lib/db/schema";
import type { Db } from "@/lib/db/client";
import { pushSubscription, type PushSubscriptionRow } from "@/lib/db/schema";
import { formatNumber } from "@/lib/i18n/tr";
import { isAllowedPushEndpoint, isValidSubscriptionKeys, type PushConfig, type PushMessage, sendPush, type SendPushOptions } from "@/lib/push/send";

/** Kullanıcı başına en fazla kayıtlı cihaz (eskiler silinir). */
export const MAX_SUBSCRIPTIONS_PER_USER = 10;

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(1000, "Abonelik adresi çok uzun.")
    .refine(isAllowedPushEndpoint, "Bu tarayıcının bildirim hizmeti desteklenmiyor."),
  keys: z
    .object({ p256dh: z.string().max(200), auth: z.string().max(100) })
    .refine((k) => isValidSubscriptionKeys(k.p256dh, k.auth), "Abonelik anahtarları geçersiz."),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionSchema>;

/** Kısa cihaz etiketi ("Chrome · Android"); tam User-Agent saklanmaz. */
export function userAgentLabel(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /SamsungBrowser\//.test(ua)
      ? "Samsung Internet"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /Firefox\/|FxiOS\//.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  const label = [browser, os].filter(Boolean).join(" · ");
  return label || null;
}

export async function savePushSubscription(
  db: Db,
  userId: string,
  householdId: string | null,
  raw: PushSubscriptionInput,
  label: string | null,
): Promise<PushSubscriptionRow> {
  const input = pushSubscriptionSchema.parse(raw);
  const values = {
    userId,
    householdId,
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgentLabel: label,
    failureCount: 0,
  };
  const [row] = await db
    .insert(pushSubscription)
    .values(values)
    .onConflictDoUpdate({ target: pushSubscription.endpoint, set: { ...values, createdAt: new Date() } })
    .returning();
  // Çok sayıda eski cihaz birikmesin: en yeni MAX_SUBSCRIPTIONS_PER_USER kalır.
  await db.execute(sql`
    delete from ${pushSubscription} where ${pushSubscription.userId} = ${userId} and ${pushSubscription.id} not in (
      select ${pushSubscription.id} from ${pushSubscription} where ${pushSubscription.userId} = ${userId}
      order by ${pushSubscription.createdAt} desc limit ${MAX_SUBSCRIPTIONS_PER_USER})`);
  return row;
}

/** Kullanıcının kendi aboneliğini siler (başkasınınkine dokunmaz). */
export async function removePushSubscription(db: Db, userId: string, endpoint: string): Promise<boolean> {
  const rows = await db
    .delete(pushSubscription)
    .where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpoint, endpoint)))
    .returning({ id: pushSubscription.id });
  return rows.length > 0;
}

export async function getUserSubscription(db: Db, userId: string, endpoint: string): Promise<PushSubscriptionRow | null> {
  const [row] = await db
    .select()
    .from(pushSubscription)
    .where(and(eq(pushSubscription.userId, userId), eq(pushSubscription.endpoint, endpoint)));
  return row ?? null;
}

export async function countUserSubscriptions(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pushSubscription)
    .where(eq(pushSubscription.userId, userId));
  return row?.n ?? 0;
}

/** Bu hane için bildirim alacak abonelikler: hanesi boş (tüm haneler) ya da bu hane olanlar. */
export async function subscriptionsForHousehold(db: Db, householdId: string, userIds: string[]): Promise<PushSubscriptionRow[]> {
  if (!userIds.length) return [];
  return db
    .select()
    .from(pushSubscription)
    .where(
      and(
        inArray(pushSubscription.userId, userIds),
        or(isNull(pushSubscription.householdId), eq(pushSubscription.householdId, householdId)),
      ),
    );
}

export interface PushDeliveryResult {
  /** Kabul edilen gönderim sayısı */
  sent: number;
  /** Silinen (404/410) abonelik sayısı */
  removed: number;
  /** Geçici hata (sayaç arttı) */
  failed: number;
}

/** Mesajı aboneliklere gönderir; sonuçlara göre aboneliği günceller ya da siler. */
export async function deliverPush(
  db: Db,
  subs: PushSubscriptionRow[],
  message: PushMessage,
  opts: SendPushOptions & { config: PushConfig | null },
): Promise<PushDeliveryResult> {
  const result: PushDeliveryResult = { sent: 0, removed: 0, failed: 0 };
  const now = opts.now ?? new Date();
  for (const s of subs) {
    const out = await sendPush(s, message, opts);
    if (out.ok) {
      result.sent++;
      await db.update(pushSubscription).set({ lastSuccessAt: now, failureCount: 0 }).where(eq(pushSubscription.id, s.id));
    } else if (out.gone) {
      result.removed++;
      await db.delete(pushSubscription).where(eq(pushSubscription.id, s.id));
    } else {
      result.failed++;
      await db
        .update(pushSubscription)
        .set({ failureCount: sql`${pushSubscription.failureCount} + 1` })
        .where(eq(pushSubscription.id, s.id));
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Uyarı bildirimi metni                                               */
/* ------------------------------------------------------------------ */

const alertText = (a: AlertRow) => (typeof a.payload?.message === "string" ? a.payload.message : "");

/**
 * Bir dağıtımdaki anlık uyarılar → tek bildirim. Kritik eksikler tek satırda toplanır (e-postadaki gibi).
 * Etiket hane başınadır: yeni bildirim aynı hanenin önceki bildiriminin yerine geçer.
 */
export function alertPushMessage(alerts: AlertRow[], householdName: string, householdId: string): PushMessage {
  const critical = alerts.filter((a) => a.rule === "MISSING_CRITICAL");
  const others = alerts.filter((a) => a.rule !== "MISSING_CRITICAL");
  const lines = others.map((a) => a.title);
  if (critical.length) {
    const names = critical.slice(0, 4).map((a) => (a.payload as { name?: string }).name ?? a.title);
    lines.unshift(`Kritik eksikler (${formatNumber(critical.length, 0)}): ${names.join(", ")}${critical.length > 4 ? "…" : ""}`);
  }
  const tag = `kiler-uyari-${householdId}`;
  if (lines.length === 1 && others.length === 1) {
    const a = others[0];
    return { title: a.title, body: [alertText(a), householdName].filter(Boolean).join("\n"), tag, url: "/uyarilar" };
  }
  const shown = lines.slice(0, 5).map((l) => `• ${l}`);
  if (lines.length > 5) shown.push(`ve ${lines.length - 5} uyarı daha`);
  return {
    title: lines.length === 1 ? lines[0] : `${householdName}: ${lines.length} yeni uyarı`,
    body: lines.length === 1 ? householdName : shown.join("\n"),
    tag,
    url: critical.length && !others.length ? "/plan?goster=kritik" : "/uyarilar",
  };
}

/** Ayarlar sayfasındaki deneme bildirimi. */
export function testPushMessage(): PushMessage {
  return {
    title: "Kiler: deneme bildirimi",
    body: "Anlık bildirimler bu cihazda çalışıyor. Kritik uyarılar e-postaya ek olarak buraya da gelecek.",
    tag: "kiler-deneme",
    url: "/ayarlar/bildirimler",
  };
}

/** Kişisel veri dışa aktarımı: kullanıcının anlık bildirim cihazları (uç nokta adresi ve anahtarlar olmadan). */
export async function pushSubscriptionsForExport(db: Db, userId: string) {
  const rows = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId)).orderBy(desc(pushSubscription.createdAt));
  return rows.map((r) => ({
    device: r.userAgentLabel,
    pushService: new URL(r.endpoint).hostname,
    createdAt: r.createdAt.toISOString(),
    lastSuccessAt: r.lastSuccessAt?.toISOString() ?? null,
    failureCount: r.failureCount,
  }));
}
