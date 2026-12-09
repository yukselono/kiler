/** Uyarı katmanı (SPEC §7, §10.4): saf fonksiyonlar. DB çalıştırıcısı ve e-posta şablonları buradan içe aktarır. */
export * from "./types";
export { evaluate, compareCandidates, RULE_FUNCTIONS } from "./evaluate";
export { alertKey, reconcile, toAlertFields } from "./dedupe";
export type { AlertKeyParts, ExistingAlert, ReconcileMatch, ReconcileResult } from "./dedupe";
export {
  DAILY_CAPPED_RULES,
  instantDecision,
  isDigestDue,
  isQuietHour,
  lastDigestSlot,
  nextDigestSlot,
  nextSendTime,
  notBeforeToDate,
  sendAfterFor,
  shouldSendInstant,
} from "./schedule";
export type { InstantAlertLike, InstantDecision, InstantOptions, InstantSkipReason } from "./schedule";
export { effectiveExpiry, isActiveLot, ACTIVE_LOT_STATUSES } from "./rules/common";
export { expiryThresholdFor } from "./rules/expiry";
export { diapersPerDay } from "./rules/milestones";
