/**
 * ORDER_DUE (SPEC §5.7, §7.1): bugün tahmini teslim günü olan, teslim alınmamış ve siparişi teslim edildi /
 * iptal durumunda olmayan satırları olan sipariş → düşük önem, anlık; yerel `orderDueHour` (18:00) öncesinde
 * gönderilmez. Sipariş başına tek uyarı (çok kalemli siparişte her satır için ayrı e-posta gitmesin). Eşik = teslim günü.
 *
 * Not: Aday yalnızca teslim günü vardır; ertesi gün düşer ve `reconcile` çözer. Dağıtıcı teslim günü 18:00'den
 * sonra en az bir kez çalışmalıdır (15:00 UTC'deki ikinci cron), yoksa uyarı gönderilmeden çözülür.
 */
import { formatDateTr } from "@/lib/dates";
import { ADVICE } from "@/lib/alerts/messages";
import type { AlertCandidate, AlertOrderLine } from "@/lib/alerts/types";
import { cmp, validDate, type RuleContext } from "./common";

const MAX_TITLES_IN_MESSAGE = 6;

export function orderDueRule(ctx: RuleContext): AlertCandidate[] {
  const hour = Math.min(23, Math.max(0, Math.floor(ctx.alerts.orderDueHour)));
  const byOrder = new Map<string, AlertOrderLine[]>();
  const lines = [...(ctx.state.orderLines ?? [])].sort((a, b) => cmp(a.id, b.id));
  for (const line of lines) {
    const eta = validDate(line.eta);
    if (!eta || eta !== ctx.today) continue;
    if (validDate(line.receivedOn)) continue;
    if (line.orderStatus === "delivered" || line.orderStatus === "cancelled") continue;
    const group = byOrder.get(line.orderId);
    if (group) group.push(line);
    else byOrder.set(line.orderId, [line]);
  }

  const out: AlertCandidate[] = [];
  for (const orderId of [...byOrder.keys()].sort(cmp)) {
    const group = byOrder.get(orderId)!;
    const first = group[0];
    const eta = ctx.today;
    const source = [first.site || null, first.orderNo ? `sipariş no ${first.orderNo}` : null].filter(Boolean).join(", ");
    const titles = group.map((l) => l.title);
    const title =
      group.length === 1
        ? `Sipariş bugün geliyor: ${first.title}`
        : `Sipariş bugün geliyor: ${first.site || "Sipariş"}${first.orderNo ? ` #${first.orderNo}` : ""} (${group.length} kalem)`;
    const list =
      group.length > 1
        ? `Kalemler: ${titles.slice(0, MAX_TITLES_IN_MESSAGE).join(", ")}${
            group.length > MAX_TITLES_IN_MESSAGE ? ` ve ${group.length - MAX_TITLES_IN_MESSAGE} kalem daha` : ""
          }. `
        : "";
    out.push({
      rule: "ORDER_DUE",
      subjectType: "order",
      subjectId: orderId,
      threshold: eta,
      severity: "low",
      channel: "instant",
      title,
      message: `${source ? `${source}. ` : ""}${list}${ADVICE.orderDue}`,
      payload: {
        orderId,
        lineIds: group.map((l) => l.id),
        titles,
        site: first.site,
        orderNo: first.orderNo ?? null,
        eta,
        etaText: formatDateTr(eta),
        advice: ADVICE.orderDue,
      },
      notBefore: { date: eta, hour },
    });
  }
  return out;
}
