/** Panodaki "Bugün" kartı: tarihi geçenler, zamanı gelen kontroller ve önemli uyarılar tek iş listesinde (saf). */
import type { checkKindLabel } from "@/lib/i18n/tr";

export type CheckKind = keyof typeof checkKindLabel;

const CHECK_TEXT: Record<CheckKind, { todo: string; done: string }> = {
  recharge: { todo: "şarj edin", done: "Şarj ettim" },
  battery_test: { todo: "pil testi yapın", done: "Yaptım" },
  pressure: { todo: "basıncı kontrol edin", done: "Baktım" },
  sensor_test: { todo: "sensörü test edin", done: "Yaptım" },
  kit_review: { todo: "gözden geçirin", done: "Baktım" },
  freeze_test: { todo: "donma testi yapın", done: "Yaptım" },
  drill: { todo: "aile tatbikatı yapın", done: "Yaptım" },
};

interface ExpiredLot {
  id: string;
  title: string;
  daysLeft: number | null;
  locationName: string | null;
  status: "active" | "opened" | "in_bag";
  /** "4 kutu" */
  amount: string;
}

export interface TodoItem {
  key: string;
  title: string;
  note: string;
  /** Gecikmiş ya da önemli: not kırmızı yazılır */
  late: boolean;
  /** Satırın konusu (kaydırma işlemleri için); kontrollerde `action` yeterlidir */
  subject?: { type: "alert"; id: string } | ({ type: "lot" } & Pick<ExpiredLot, "id" | "status" | "amount">);
  action: { type: "check"; checkId: string; label: string } | { type: "link"; href: string; label: string };
}

export interface TodoInput {
  today: string;
  alerts: { id: string; title: string; href: string | null }[];
  /** Tarihi geçmiş lotlar (en eski önce); daysLeft < 0 */
  expired: ExpiredLot[];
  /** Önümüzdeki 7 günün ve gecikenlerin kontrolleri (tarih sırasında) */
  checks: { id: string; kind: CheckKind; subject: string | null; nextDueOn: string }[];
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);
const capital = (s: string) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);

/** `due`: bugün yapılacaklar; `upcoming`: bu hafta içinde zamanı gelecek kontroller. */
export function todoItems(input: TodoInput): { due: TodoItem[]; upcoming: TodoItem[] } {
  const due: TodoItem[] = [];
  const upcoming: TodoItem[] = [];
  for (const a of input.alerts) {
    due.push({ key: `u-${a.id}`, title: a.title, note: "Önemli uyarı", late: true, subject: { type: "alert", id: a.id }, action: { type: "link", href: a.href ?? "/uyarilar", label: "Aç" } });
  }
  for (const l of input.expired) {
    const place = l.locationName ? ` · ${l.locationName}` : "";
    due.push({
      key: `l-${l.id}`,
      title: l.title,
      note: `Tarihi ${-(l.daysLeft ?? 0)} gün geçti${place}`,
      late: true,
      subject: { type: "lot", id: l.id, status: l.status, amount: l.amount },
      action: { type: "link", href: `/envanter/${l.id}`, label: "Bak" },
    });
  }
  for (const c of input.checks) {
    const left = dayDiff(c.nextDueOn, input.today);
    const text = CHECK_TEXT[c.kind];
    const item: TodoItem = {
      key: `k-${c.id}`,
      title: c.subject ? `${c.subject}: ${text.todo}` : capital(text.todo),
      note: left < 0 ? `${-left} gün gecikti` : left === 0 ? "Son gün bugün" : `${left} gün sonra`,
      late: left < 0,
      action: c.kind === "drill" ? { type: "link", href: "/tatbikat", label: "Başlat" } : { type: "check", checkId: c.id, label: text.done },
    };
    (left <= 0 ? due : upcoming).push(item);
  }
  return { due, upcoming };
}
