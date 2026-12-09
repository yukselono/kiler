/**
 * E-postadaki tek kullanımlık düğmeler (SPEC §7.4, AC-ALR-04). Girişsiz çalışır; yalnızca tehlikesiz işlemler
 * (tüketildi, 7 gün ertele, listeye ekle, abonelikten çık). Rota yalnızca HTML üretir; kurallar buradadır.
 *
 * Abonelikten çıkma bağlantısı istisnadır: 180 gün geçerlidir ve tekrar kullanılabilir (işlem zaten idempotent);
 * posta istemcilerinin tek tıkla çıkış isteği (RFC 8058) yeniden denense de "kullanıldı" hatası almaz.
 */
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { alert, catalogItem, emailActionToken, lot, membership } from "@/lib/db/schema";
import { addToList } from "@/lib/services/list";
import { consumeLot } from "@/lib/services/lots";
import { safeErrorMessage } from "@/lib/observability";
import { hashToken } from "@/lib/services/notify";

export type EmailAction = (typeof emailActionToken.$inferSelect)["action"];

export const EMAIL_ACTION_TEXT: Record<EmailAction, { question: string; done: string; button: string }> = {
  consume: { question: "Bu ürünü tüketildi olarak işaretleyelim mi?", done: "Tüketildi olarak işaretlendi.", button: "Evet, tüketildi" },
  snooze7: { question: "Bu uyarıyı 7 gün erteleyelim mi?", done: "Uyarı 7 gün ertelendi.", button: "Evet, ertele" },
  add_to_list: { question: "Alışveriş listesine ekleyelim mi?", done: "Alışveriş listesine eklendi.", button: "Evet, listeye ekle" },
  unsubscribe: {
    question: "Bu haneden gelen tüm e-postalardan çıkmak istiyor musunuz?",
    done: "Abonelikten çıktınız. Ayarlar → Bildirimler'den yeniden açabilirsiniz.",
    button: "Abonelikten çık",
  },
};

export const EMAIL_ACTION_ERROR = {
  unknown: "Bu bağlantı tanınmadı.",
  used: "Bu bağlantı daha önce kullanıldı. Düğmeler tek kullanımlıktır.",
  expired: "Bu bağlantının süresi doldu.",
  incomplete: "Bağlantı eksik.",
  notMember: "Bu haneye artık üye değilsiniz.",
  viewer: "İzleyiciler değişiklik yapamaz.",
  lotGone: "Bu ürün stokta değil; daha önce tüketilmiş ya da silinmiş olabilir.",
  alertGone: "Uyarı bulunamadı.",
  gapGone: "Eksik bilgisi bulunamadı.",
} as const;

const SNOOZE_MS = 7 * 86_400_000;
/** Stokta sayılan lot durumları: yalnızca bunlar "tüketildi" yapılabilir. */
const IN_STOCK = ["active", "opened", "in_bag"] as const;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
/** Tekrar kullanılabilen (idempotent) işlemler */
const reusable = (action: EmailAction) => action === "unsubscribe";

export type EmailActionOutcome =
  | { ok: true; action: EmailAction }
  | { ok: false; reason: string; /** 410: bağlantı kullanılamaz; 500: beklenmeyen hata, bağlantı yeniden denenebilir */ status: 410 | 500 };

async function loadToken(db: Db, token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await db.select().from(emailActionToken).where(eq(emailActionToken.tokenHash, hashToken(token)));
  return row ?? null;
}

/** Onay sayfası için: bağlantı hâlâ kullanılabilir mi, hangi işlem ve hangi uyarı? (Hiçbir şeyi değiştirmez.) */
export async function previewEmailAction(
  db: Db,
  token: string,
  now = new Date(),
): Promise<{ ok: true; action: EmailAction; subjectTitle: string | null } | { ok: false; reason: string }> {
  const t = await loadToken(db, token);
  if (!t) return { ok: false, reason: EMAIL_ACTION_ERROR.unknown };
  if (t.usedAt && !reusable(t.action)) return { ok: false, reason: EMAIL_ACTION_ERROR.used };
  if (t.expiresAt < now) return { ok: false, reason: EMAIL_ACTION_ERROR.expired };
  let subjectTitle: string | null = null;
  if (t.alertId) {
    const [a] = await db.select({ title: alert.title }).from(alert).where(eq(alert.id, t.alertId));
    subjectTitle = a?.title ?? null;
  }
  return { ok: true, action: t.action, subjectTitle };
}

class Refusal extends Error {}

/**
 * Bağlantıyı kullanır. "Kullanıldı" işareti ve işlem aynı veritabanı işleminde yapılır: aynı anda iki tıklamada
 * yalnızca biri çalışır; beklenmeyen bir hata olursa işaret geri alınır ve bağlantı yeniden denenebilir.
 * Kalıcı nedenle reddedilen bağlantı (üyelik bitti, ürün yok…) kullanılmış sayılır.
 */
export async function runEmailAction(
  db: Db,
  token: string,
  now = new Date(),
  opts: { /** Yalnızca bu işlemlere izin ver (ör. tek tıkla çıkış isteği yalnızca "unsubscribe") */ onlyActions?: EmailAction[] } = {},
): Promise<EmailActionOutcome> {
  const t = await loadToken(db, token);
  if (!t) return { ok: false, reason: EMAIL_ACTION_ERROR.unknown, status: 410 };
  if (opts.onlyActions && !opts.onlyActions.includes(t.action)) return { ok: false, reason: EMAIL_ACTION_ERROR.unknown, status: 410 };
  if (t.expiresAt < now) return { ok: false, reason: EMAIL_ACTION_ERROR.expired, status: 410 };

  try {
    return await db.transaction(async (tx) => {
      const claimed = await tx
        .update(emailActionToken)
        .set({ usedAt: t.usedAt ?? now })
        .where(
          reusable(t.action)
            ? eq(emailActionToken.tokenHash, t.tokenHash)
            : and(eq(emailActionToken.tokenHash, t.tokenHash), isNull(emailActionToken.usedAt)),
        )
        .returning({ tokenHash: emailActionToken.tokenHash });
      if (!claimed.length) return { ok: false, reason: EMAIL_ACTION_ERROR.used, status: 410 } as const;
      try {
        await perform(tx, t, now);
      } catch (err) {
        // Kalıcı ret: işaret kalır (aynı bağlantı yine aynı sonucu verirdi).
        if (err instanceof Refusal) return { ok: false, reason: err.message, status: 410 } as const;
        throw err;
      }
      return { ok: true, action: t.action } as const;
    });
  } catch (err) {
    console.error("[email-action]", safeErrorMessage(err));
    return { ok: false, reason: "İşlem yapılamadı. Biraz sonra yeniden deneyin ya da uygulamadan yapın.", status: 500 };
  }
}

async function perform(tx: Db, t: typeof emailActionToken.$inferSelect, now: Date) {
  if (!t.householdId || !t.userId) throw new Refusal(EMAIL_ACTION_ERROR.incomplete);
  const householdId = t.householdId;
  const userId = t.userId;

  const [m] = await tx
    .select()
    .from(membership)
    .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)));
  if (!m) throw new Refusal(EMAIL_ACTION_ERROR.notMember);
  if (t.action !== "unsubscribe" && m.role === "viewer") throw new Refusal(EMAIL_ACTION_ERROR.viewer);

  switch (t.action) {
    case "consume": {
      if (!t.subjectId) throw new Refusal(EMAIL_ACTION_ERROR.incomplete);
      const [row] = await tx
        .select({ id: lot.id })
        .from(lot)
        .where(and(eq(lot.id, t.subjectId), eq(lot.householdId, householdId), inArray(lot.status, [...IN_STOCK])));
      if (!row) throw new Refusal(EMAIL_ACTION_ERROR.lotGone);
      await consumeLot(tx, householdId, userId, row.id);
      return;
    }
    case "snooze7": {
      if (!t.alertId) throw new Refusal(EMAIL_ACTION_ERROR.incomplete);
      const done = await tx
        .update(alert)
        .set({ state: "snoozed", snoozeUntil: new Date(now.getTime() + SNOOZE_MS) })
        .where(and(eq(alert.id, t.alertId), eq(alert.householdId, householdId)))
        .returning({ id: alert.id });
      if (!done.length) throw new Refusal(EMAIL_ACTION_ERROR.alertGone);
      return;
    }
    case "add_to_list": {
      if (!t.alertId) throw new Refusal(EMAIL_ACTION_ERROR.incomplete);
      const [a] = await tx
        .select()
        .from(alert)
        .where(and(eq(alert.id, t.alertId), eq(alert.householdId, householdId)));
      if (!a) throw new Refusal(EMAIL_ACTION_ERROR.alertGone);
      if (a.subjectType === "lot") {
        const [row] = await tx
          .select({ lot, item: catalogItem })
          .from(lot)
          .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
          .where(and(eq(lot.id, a.subjectId), eq(lot.householdId, householdId)));
        if (!row) throw new Refusal(EMAIL_ACTION_ERROR.lotGone);
        await addToList(tx, householdId, userId, [{ catalogItemId: row.item.id, quantity: row.lot.quantity, unit: row.lot.unit }]);
        return;
      }
      const p = (a.payload ?? {}) as { planId?: string; slug?: string; gap?: number; unit?: string };
      const items = p.slug
        ? await tx
            .select()
            .from(catalogItem)
            .where(and(eq(catalogItem.slug, p.slug), or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId))))
        : [];
      const item = items.find((i) => i.householdId === householdId) ?? items[0];
      if (!item || !p.gap || !p.unit) throw new Refusal(EMAIL_ACTION_ERROR.gapGone);
      await addToList(tx, householdId, userId, [{ catalogItemId: item.id, planId: p.planId ?? null, quantity: p.gap, unit: p.unit }]);
      return;
    }
    case "unsubscribe": {
      await tx
        .update(membership)
        .set({ notify: { ...(m.notify ?? {}), unsubscribed: true } })
        .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)));
      return;
    }
  }
}
