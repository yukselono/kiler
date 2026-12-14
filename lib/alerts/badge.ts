/**
 * Uygulama simgesindeki rozet sayısı (SPEC §5.19): açık önemli uyarılar, yani anlık kanaldaki uyarılar ve yakın
 * deprem. Saf: pano, günlük dağıtım ve deprem işi ortak kullanır.
 */
export function badgeCount(alerts: readonly { channel: string; rule: string }[]): number {
  return alerts.filter((a) => a.channel === "instant" || a.rule === "QUAKE_NEARBY").length;
}
