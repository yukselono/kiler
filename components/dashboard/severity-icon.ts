/**
 * Uyarı önem derecesi simgeleri. "use client" dosyasından dışa aktarılan nesneler sunucu bileşeninde istemci
 * referansına dönüştüğünden (değeri okunamaz) bu eşleme ayrı, ortak bir modülde durur.
 */
import { AlertOctagon, AlertTriangle, Info, type LucideIcon, Megaphone } from "lucide-react";
import type { severityLabel } from "@/lib/i18n/tr";

export type Severity = keyof typeof severityLabel;

export const SEVERITY_ICON: Record<Severity, LucideIcon> = {
  critical: AlertOctagon,
  high: AlertTriangle,
  medium: Megaphone,
  low: Info,
};
