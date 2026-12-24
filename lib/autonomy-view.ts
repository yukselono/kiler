/**
 * Özerklik sonucunun (lib/engine/autonomy.ts) ekrandaki dili: kavanozlar ve başlık. Saf; pano (sunucu) ve kesinti
 * modu (çevrimdışı istemci) ortak kullanır.
 *
 * Başlık yalnızca su ve gıdaya bakar: tek bir pilin eksik olması "0 gün" dedirtmez. Eksik pil, gaz ve şarj notta
 * ve kavanozda ayrıca görünür.
 */
import type { AutonomyPart, AutonomyResult } from "@/lib/engine/autonomy";
import { formatNumber } from "@/lib/i18n/tr";

export interface JarView {
  key: "water" | "food" | "cooking" | "light";
  label: string;
  days: number;
  /** Doluluk 0..1 (plan süresine göre) */
  level: number;
  emptyText: string;
}

type Result = Pick<AutonomyResult, "resources">;

/** Kavanozun dolu sayıldığı süre: plan yoksa iki hafta */
const DEFAULT_PLAN_DAYS = 14;

const resource = (r: Result, key: AutonomyResult["resources"][number]["key"]) => r.resources.find((x) => x.key === key);

/** Bu senaryoda gereken güç kalemleri (ihtiyaç varsa) */
function powerParts(r: Result): AutonomyPart[] {
  const power = resource(r, "power");
  return power?.applies ? (power.parts ?? []).filter((p) => p.perDay > 0 && p.days != null) : [];
}

const batteries = (r: Result) => powerParts(r).filter((p) => p.key !== "phones");

/** Yalnızca bu senaryoda gereken kaynaklar; fener = en önce biten pil türü. */
export function autonomyJars(r: Result, planDays: number = DEFAULT_PLAN_DAYS): JarView[] {
  const out: JarView[] = [];
  const add = (key: JarView["key"], label: string, emptyText: string, days: number | null | undefined) => {
    if (days != null) out.push({ key, label, emptyText, days, level: Math.min(1, days / Math.max(1, planDays)) });
  };
  const daysOf = (key: "water" | "food" | "cooking") => {
    const x = resource(r, key);
    return x?.applies ? x.days : null;
  };
  add("water", "Su", "Su yok", daysOf("water"));
  add("food", "Gıda", "Gıda yok", daysOf("food"));
  add("cooking", "Ocak gazı", "Gaz yok", daysOf("cooking"));
  const b = batteries(r);
  add("light", "Fener", "Pil yok", b.length ? Math.min(...b.map((p) => p.days as number)) : null);
  return out;
}

const MAX_DAYS = 365;

/** "9 gün", "1 günden az", "yok" (abartmamak için aşağı yuvarlanır) */
const span = (days: number) => (days <= 0 ? "yok" : days < 1 ? "1 günden az" : days > MAX_DAYS ? "1 yıldan fazla" : `${Math.floor(days)} gün`);

/** Kavanozun altı ve listeler: "7,7 gün", "126 gün", "365+ gün"; uzun sayı komşu kavanoza taşmaz */
export const daysText = (days: number) => (days > MAX_DAYS ? `${MAX_DAYS}+ gün` : `${formatNumber(days, days >= 100 ? 0 : 1)} gün`);

/** "Su ve gıda 9 gün yeter" / "Su 2 gün, gıda 9 gün yeter" / "Su yok, gıda 9 gün yeter" */
export function supplyHeadline(r: Result): string {
  const all = autonomyJars(r).filter((j) => j.key === "water" || j.key === "food");
  if (all.length === 0) return "Kaç gün yeteceği hesaplanamadı";
  // "yok" olan önce söylenir; cümle "yeter" ile biter.
  const rows = all.map((j) => ({ label: j.label, text: span(j.days) })).sort((a, b) => Number(b.text === "yok") - Number(a.text === "yok"));
  if (rows.every((x) => x.text === "yok")) return rows.length === 2 ? "Su ve gıda kaydı yok" : `${rows[0].label} kaydı yok`;
  if (rows.length === 2 && rows[0].text === rows[1].text) return `Su ve gıda ${rows[0].text} yeter`;
  const s = rows.map((x, i) => `${i ? x.label.toLocaleLowerCase("tr-TR") : x.label} ${x.text}`).join(", ");
  return `${s} yeter`;
}

/** Başlığın altındaki tek cümle: plan süresi ve ilk alınacak şey. */
export function supplyNote(r: Result, planDays: number | null): string {
  const out: string[] = [];
  if (planDays != null) out.push(`Plan ${planDays} gün.`);
  const jars = autonomyJars(r);
  if (jars.length === 0) return [...out, "Hesap için haneye kişi ekleyin."].join(" ");
  const missing = batteries(r).filter((p) => p.days === 0);
  const gas = jars.find((j) => j.key === "cooking");
  if (missing.length) out.push(`Fenerler için ${missing.map((p) => p.label.replace(/ pil$/, "")).join(" ve ")} pil alın.`);
  if (gas?.days === 0) out.push("Ocak için gaz kartuşu alın.");
  if (!missing.length && gas?.days !== 0) {
    const phones = powerParts(r).find((p) => p.key === "phones");
    const rest = jars.filter((j) => j.key === "cooking" || j.key === "light").map((j) => ({ label: j.label, days: j.days }));
    if (phones) rest.push({ label: "Telefon şarjı", days: phones.days as number });
    const main = Math.min(...jars.filter((j) => j.key === "water" || j.key === "food").map((j) => j.days));
    const first = rest.sort((a, b) => a.days - b.days)[0];
    if (first && first.days < main) {
      out.push(first.days === 0 ? "Telefonlar için powerbank yok." : `İlk biten: ${first.label.toLocaleLowerCase("tr-TR")}, ${formatNumber(first.days, 1)} gün.`);
    }
  }
  return out.join(" ");
}
