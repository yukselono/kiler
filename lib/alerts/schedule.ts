/**
 * Gönderim zamanlaması (SPEC §7.3) — saf fonksiyonlar; tüm "yerel" saatler verilen IANA saat diliminde
 * (varsayılan Europe/Istanbul, UTC+3) hesaplanır, makinenin saat dilimine bağlı değildir.
 *
 * - Sessiz saatler (varsayılan 22:00–08:00, gece yarısını sarar): bu aralıkta tetiklenen anlık uyarılar
 *   sessiz saat bitiminde (08:00) gönderilir.
 * - Haftalık özet: varsayılan Pazar 10:00 (üye ayarı). En son özet dilimi ≤ şimdi; son özet o dilimden önceyse özet zamanı.
 * - Anlık karar: kanal, üye ayarları, durum, `notBefore`/`sendAfter`, sessiz saatler ve MISSING_CRITICAL için
 *   "günde en fazla bir anlık e-posta" sınırı.
 */
import { DEFAULT_TZ, addDays, hourInTz, todayInTz, weekday, zonedTimeToUtc } from "@/lib/dates";
import type { NotifySettings } from "@/lib/notify";
import type { AlertCandidate, AlertChannel, AlertLifecycleState, AlertRule, NotBefore } from "./types";

const mod = (n: number, m: number) => ((Math.trunc(n) % m) + m) % m;

/* ------------------------------------------------------------------ */
/* Sessiz saatler                                                      */
/* ------------------------------------------------------------------ */

/**
 * Şu an üyenin sessiz saatlerinde mi? [quietStart, quietEnd) saat aralığı; quietStart > quietEnd ise gece
 * yarısını sarar (22–8: 22:00 … 07:59). quietStart = quietEnd → sessiz saat yok.
 */
export function isQuietHour(
  now: Date,
  settings: Pick<NotifySettings, "quietStart" | "quietEnd">,
  tz: string = DEFAULT_TZ,
): boolean {
  const start = mod(settings.quietStart, 24);
  const end = mod(settings.quietEnd, 24);
  if (start === end) return false;
  const h = hourInTz(now, tz);
  return start < end ? h >= start && h < end : h >= start || h < end;
}

/** Sessiz saatteyse bir sonraki yerel quietEnd:00 anı; değilse şimdi (kopya). */
export function nextSendTime(
  now: Date,
  settings: Pick<NotifySettings, "quietStart" | "quietEnd">,
  tz: string = DEFAULT_TZ,
): Date {
  if (!isQuietHour(now, settings, tz)) return new Date(now.getTime());
  const end = mod(settings.quietEnd, 24);
  const localDay = todayInTz(tz, now);
  let at = zonedTimeToUtc(localDay, end, 0, tz);
  if (at.getTime() <= now.getTime()) at = zonedTimeToUtc(addDays(localDay, 1), end, 0, tz);
  return at;
}

/** `notBefore` (yerel gün + saat) → UTC anı. ORDER_DUE: teslim günü 18:00 TR = 15:00 UTC. */
export function notBeforeToDate(notBefore: NotBefore, tz: string = DEFAULT_TZ): Date {
  return zonedTimeToUtc(notBefore.date, mod(notBefore.hour, 24), 0, tz);
}

/** Uyarı kaydının `send_after` değeri: max(şimdi, notBefore). Sessiz saatler üyeye göre ayrıca uygulanır. */
export function sendAfterFor(candidate: Pick<AlertCandidate, "notBefore">, now: Date, tz: string = DEFAULT_TZ): Date {
  if (!candidate.notBefore) return new Date(now.getTime());
  const nb = notBeforeToDate(candidate.notBefore, tz);
  return nb.getTime() > now.getTime() ? nb : new Date(now.getTime());
}

/* ------------------------------------------------------------------ */
/* Haftalık özet                                                       */
/* ------------------------------------------------------------------ */

/** En son yerel `digestDay` @ `digestHour`:00 anı (≤ şimdi). digestDay: 0 = Pazar. */
export function lastDigestSlot(
  now: Date,
  settings: Pick<NotifySettings, "digestDay" | "digestHour">,
  tz: string = DEFAULT_TZ,
): Date {
  const day = mod(settings.digestDay, 7);
  const hour = mod(settings.digestHour, 24);
  const localDay = todayInTz(tz, now);
  const slotDay = addDays(localDay, -mod(weekday(localDay) - day, 7));
  const slot = zonedTimeToUtc(slotDay, hour, 0, tz);
  return slot.getTime() <= now.getTime() ? slot : zonedTimeToUtc(addDays(slotDay, -7), hour, 0, tz);
}

/** Bir sonraki özet dilimi (> şimdi). */
export function nextDigestSlot(
  now: Date,
  settings: Pick<NotifySettings, "digestDay" | "digestHour">,
  tz: string = DEFAULT_TZ,
): Date {
  const last = lastDigestSlot(now, settings, tz);
  return zonedTimeToUtc(addDays(todayInTz(tz, last), 7), mod(settings.digestHour, 24), 0, tz);
}

/**
 * Özet gönderilmeli mi? Özet kapalıysa ya da abonelikten çıkıldıysa hayır; aksi halde son özet hiç
 * gönderilmediyse ya da en son özet diliminden önce gönderildiyse evet (aynı dilimde ikinci kez değil).
 */
export function isDigestDue(
  now: Date,
  settings: NotifySettings,
  lastDigestAt: Date | null | undefined,
  tz: string = DEFAULT_TZ,
): boolean {
  if (!settings.digest || settings.unsubscribed) return false;
  if (!lastDigestAt) return true;
  return lastDigestAt.getTime() < lastDigestSlot(now, settings, tz).getTime();
}

/* ------------------------------------------------------------------ */
/* Anlık e-posta kararı                                                */
/* ------------------------------------------------------------------ */

/** Anlık e-postası yerel günde en fazla bir kez gönderilen kurallar (SPEC §7.1: "günde en fazla bir, sonra özet"). */
export const DAILY_CAPPED_RULES: readonly AlertRule[] = ["MISSING_CRITICAL"];

/** Aday (`evaluate` çıktısı) ya da uyarı kaydı. Adayda durum yoktur (= açık). */
export interface InstantAlertLike {
  rule: string;
  channel: AlertChannel;
  state?: AlertLifecycleState;
  notBefore?: NotBefore | null;
  /** Kayıttaki `send_after` */
  sendAfter?: Date | null;
}

export interface InstantOptions {
  /**
   * Bu üye bu uyarıyı son açılışından/yeniden açılışından beri anlık e-postayla zaten aldı.
   * Verilmezse `state === "notified"` kabul edilir; üye bazında izleyen dağıtıcı (alert_delivery) henüz
   * almamış üye için açıkça `false` verir (ör. sessiz saati farklı olan ikinci üye).
   */
  delivered?: boolean;
  /** Bu üyeye aynı kuraldan gönderilen son anlık e-postanın zamanı (günlük sınır için) */
  lastInstantSameRuleAt?: Date | null;
}

export type InstantSkipReason =
  | "unsubscribed"
  | "digest_channel"
  | "instant_disabled"
  | "resolved"
  | "acknowledged"
  | "snoozed"
  | "already_sent";

export type InstantDecision =
  | { action: "send" }
  /** Şimdi değil; `until` anında yeniden değerlendirin (sessiz saat bitimi, notBefore, ertesi gün) */
  | { action: "wait"; until: Date; reason: "quiet_hours" | "not_before" | "daily_cap" }
  /** Bu üyeye anlık gönderilmez (özette görünebilir) */
  | { action: "skip"; reason: InstantSkipReason };

export function instantDecision(
  alert: InstantAlertLike,
  settings: NotifySettings,
  now: Date,
  tz: string = DEFAULT_TZ,
  opts: InstantOptions = {},
): InstantDecision {
  if (settings.unsubscribed) return { action: "skip", reason: "unsubscribed" };
  if (alert.channel !== "instant") return { action: "skip", reason: "digest_channel" };
  if (!settings.instant) return { action: "skip", reason: "instant_disabled" };
  if (alert.state === "resolved") return { action: "skip", reason: "resolved" };
  if (alert.state === "acknowledged") return { action: "skip", reason: "acknowledged" };
  if (alert.state === "snoozed") return { action: "skip", reason: "snoozed" };
  if (opts.delivered ?? alert.state === "notified") return { action: "skip", reason: "already_sent" };

  let earliest = now.getTime();
  if (alert.sendAfter) earliest = Math.max(earliest, alert.sendAfter.getTime());
  if (alert.notBefore) earliest = Math.max(earliest, notBeforeToDate(alert.notBefore, tz).getTime());
  if (earliest > now.getTime()) {
    return { action: "wait", until: nextSendTime(new Date(earliest), settings, tz), reason: "not_before" };
  }

  if (
    (DAILY_CAPPED_RULES as readonly string[]).includes(alert.rule) &&
    opts.lastInstantSameRuleAt &&
    todayInTz(tz, opts.lastInstantSameRuleAt) === todayInTz(tz, now)
  ) {
    const nextDay = zonedTimeToUtc(addDays(todayInTz(tz, now), 1), 0, 0, tz);
    return { action: "wait", until: nextSendTime(nextDay, settings, tz), reason: "daily_cap" };
  }

  if (isQuietHour(now, settings, tz)) {
    return { action: "wait", until: nextSendTime(now, settings, tz), reason: "quiet_hours" };
  }
  return { action: "send" };
}

/** Bu üyeye şimdi anlık e-posta gönderilmeli mi? (bkz. instantDecision) */
export function shouldSendInstant(
  alert: InstantAlertLike,
  settings: NotifySettings,
  now: Date,
  tz: string = DEFAULT_TZ,
  opts: InstantOptions = {},
): boolean {
  return instantDecision(alert, settings, now, tz, opts).action === "send";
}
