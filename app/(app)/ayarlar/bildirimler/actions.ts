"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import type { NotifySettings } from "@/lib/notify";
import { pushConfig } from "@/lib/push/send";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import {
  countUserSubscriptions,
  deliverPush,
  getUserSubscription,
  type PushSubscriptionInput,
  pushSubscriptionSchema,
  removePushSubscription,
  savePushSubscription,
  testPushMessage,
  userAgentLabel,
} from "@/lib/services/push";
import { notifySettingsSchema, updateMemberNotify } from "@/lib/services/settings";
import { assertHousehold, parseInput } from "../_lib/server";

/** Üyenin kendi bildirim ayarları (her rol; yalnızca kendi üyeliği değişir). */
export async function saveNotifyAction(householdId: string, settings: NotifySettings): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "viewer");
    const data = parseInput(notifySettingsSchema, settings);
    await updateMemberNotify(db, ctx.householdId, ctx.user.id, data);
    refresh();
    return undefined;
  });
}

/* ------------------------------------------------------------------ */
/* Web Push: bu cihazın aboneliği (yalnızca kendi aboneliği)           */
/* ------------------------------------------------------------------ */

function requirePush() {
  const config = pushConfig();
  if (!config) throw new UserError("Anlık bildirimler bu sunucuda henüz yapılandırılmadı.");
  return config;
}

const endpointOf = (value: unknown) => {
  if (typeof value !== "string" || !value || value.length > 1000) throw new UserError("Abonelik bulunamadı.");
  return value;
};

/**
 * Bu cihazın aboneliğini kaydeder. Abonelik kullanıcının tüm haneleri için geçerlidir; hangi hanenin uyarılarının
 * geleceğini her hanedeki "anlık bildirim" ayarı belirler.
 */
export async function savePushSubscriptionAction(householdId: string, subscription: PushSubscriptionInput): Promise<ActionResult<{ devices: number }>> {
  return runAction(async () => {
    const ctx = await assertHousehold(householdId, "viewer");
    requirePush();
    const data = parseInput(pushSubscriptionSchema, subscription);
    const ua = (await headers()).get("user-agent");
    await savePushSubscription(db, ctx.user.id, null, data, userAgentLabel(ua));
    return { devices: await countUserSubscriptions(db, ctx.user.id) };
  });
}

export async function removePushSubscriptionAction(endpoint: string): Promise<ActionResult<{ devices: number }>> {
  return runAction(async () => {
    const ctx = await assertMember("viewer");
    await removePushSubscription(db, ctx.user.id, endpointOf(endpoint));
    return { devices: await countUserSubscriptions(db, ctx.user.id) };
  });
}

/** Bu cihaza deneme bildirimi (kullanıcı başına saatte en fazla 10). */
export async function sendTestPushAction(endpoint: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await assertMember("viewer");
    const config = requirePush();
    const sub = await getUserSubscription(db, ctx.user.id, endpointOf(endpoint));
    if (!sub) throw new UserError("Bu cihaz kayıtlı değil. Anlık bildirimi kapatıp yeniden açın.");
    const limit = await consumeRateLimit(db, `push-test:${ctx.user.id}`, { windowMs: 3_600_000, max: 10 });
    if (!limit.allowed) throw new UserError("Çok fazla deneme bildirimi gönderildi; bir saat sonra tekrar deneyin.");
    const res = await deliverPush(db, [sub], testPushMessage(), { config, urgency: "normal", ttlSeconds: 600 });
    if (res.sent) return undefined;
    if (res.removed) throw new UserError("Bu cihazın aboneliği artık geçerli değil. Anlık bildirimi kapatıp yeniden açın.");
    throw new UserError("Bildirim gönderilemedi; biraz sonra tekrar deneyin.");
  });
}
