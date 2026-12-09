/**
 * Tekilleştirme ve yaşam döngüsü (SPEC §7.2): `(hane, kural, nesne türü, nesne, eşik)` için tek kayıt.
 *
 * `reconcile(existing, candidates, now)` — bir hanenin mevcut uyarı kayıtları ile `evaluate` adaylarını karşılaştırır:
 * - create:   anahtar yeni → kayıt aç (durum `open`; dağıtıcı gönderince `notified`).
 * - reopen:   kayıt `resolved` ve koşul geri geldi → `open` (yeniden gönderilir).
 * - touch:    kayıt `open | notified | acknowledged` ya da erteleme süresi dolmamış `snoozed` → yalnızca
 *             içerik (başlık, mesaj, yük, önem, kanal) ve `last_seen_at` güncellenir; durum değişmez, yeniden gönderilmez.
 * - unsnooze: kayıt `snoozed`, `snoozeUntil ≤ now` (ya da boş) ve hâlâ aday → `open`, erteleme temizlenir (yeniden gönderilir).
 * - resolve:  çözülmemiş kaydın anahtarı artık aday değil → `resolved` (otomatik çözülme, AC-ALR-05).
 *             EXPIRY_SOON'da bir sonraki eşiğe geçilince önceki eşik de böyle çözülür.
 *
 * Fonksiyon mevcut kayıt tipini korur (`E`): Drizzle `AlertRow` doğrudan verilebilir.
 */
import { DEFAULT_TZ } from "@/lib/dates";
import { sendAfterFor } from "./schedule";
import type { AlertCandidate, AlertLifecycleState } from "./types";

export interface AlertKeyParts {
  rule: string;
  subjectType: string;
  subjectId: string;
  threshold: string;
}

/** "EXPIRY_SOON|lot|<id>|14" */
export function alertKey(a: AlertKeyParts): string {
  return `${a.rule}|${a.subjectType}|${a.subjectId}|${a.threshold}`;
}

export interface ExistingAlert extends AlertKeyParts {
  id: string;
  state: AlertLifecycleState;
  snoozeUntil?: Date | null;
}

export interface ReconcileMatch<E extends ExistingAlert = ExistingAlert> {
  alert: E;
  candidate: AlertCandidate;
}

export interface ReconcileResult<E extends ExistingAlert = ExistingAlert> {
  create: AlertCandidate[];
  reopen: ReconcileMatch<E>[];
  touch: ReconcileMatch<E>[];
  unsnooze: ReconcileMatch<E>[];
  resolve: E[];
}

export function reconcile<E extends ExistingAlert>(
  existing: readonly E[],
  candidates: readonly AlertCandidate[],
  now: Date,
): ReconcileResult<E> {
  const byKey = new Map<string, E>();
  for (const alert of existing) {
    const key = alertKey(alert);
    const prev = byKey.get(key);
    // Benzersiz anahtar nedeniyle tekrar beklenmez; olursa çözülmemiş kayıt tercih edilir.
    if (!prev || (prev.state === "resolved" && alert.state !== "resolved")) byKey.set(key, alert);
  }

  const result: ReconcileResult<E> = { create: [], reopen: [], touch: [], unsnooze: [], resolve: [] };
  const seen = new Set<string>();

  for (const candidate of candidates) {
    const key = alertKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    const alert = byKey.get(key);
    if (!alert) {
      result.create.push(candidate);
    } else if (alert.state === "resolved") {
      result.reopen.push({ alert, candidate });
    } else if (alert.state === "snoozed") {
      const expired = !alert.snoozeUntil || alert.snoozeUntil.getTime() <= now.getTime();
      (expired ? result.unsnooze : result.touch).push({ alert, candidate });
    } else {
      result.touch.push({ alert, candidate });
    }
  }

  for (const [key, alert] of byKey) {
    if (!seen.has(key) && alert.state !== "resolved") result.resolve.push(alert);
  }
  return result;
}

/**
 * Adayı `alert` tablosu alanlarına çevirir (create / reopen / touch / unsnooze için).
 * `message` ayrı sütun olmadığından `payload.message` içine yazılır; `sendAfter` = max(now, notBefore).
 */
export function toAlertFields(candidate: AlertCandidate, now: Date, tz: string = DEFAULT_TZ) {
  return {
    rule: candidate.rule,
    subjectType: candidate.subjectType,
    subjectId: candidate.subjectId,
    threshold: candidate.threshold,
    severity: candidate.severity,
    channel: candidate.channel,
    title: candidate.title,
    payload: { ...candidate.payload, message: candidate.message ?? null } as Record<string, unknown>,
    sendAfter: sendAfterFor(candidate, now, tz),
  };
}
