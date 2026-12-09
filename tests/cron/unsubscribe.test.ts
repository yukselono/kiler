/**
 * Tek tıkla abonelikten çıkış (RFC 8058): POST `List-Unsubscribe=One-Click` onay sayfası olmadan çıkış yapar;
 * bağlantı tekrar kullanılabilir ve 180 gün geçerlidir; tek tıkla istek başka düğmeleri tetikleyemez.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { EMAIL_ACTION_ERROR, previewEmailAction, runEmailAction } from "@/lib/services/email-actions";
import { createActionToken } from "@/lib/services/notify";
import { createImportTestDb } from "../import/db";
import { DAY, makeAlertingHousehold, NOW } from "./helpers";

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("@/lib/db/client", () => ({
  db: new Proxy(
    {},
    {
      get(_t, prop) {
        const real = holder.db as Record<string | symbol, unknown>;
        const v = real[prop];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(real) : v;
      },
    },
  ),
}));

let db: Db;
let client: PGlite;
let POST: (req: Request, ctx: { params: Promise<{ token: string }> }) => Promise<Response>;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  holder.db = db;
  ({ POST } = (await import("@/app/api/email-action/[token]/route")) as unknown as { POST: typeof POST });
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const ctxFor = (token: string) => ({ params: Promise.resolve({ token }) });

function oneClick(token: string, type: "urlencoded" | "multipart" = "urlencoded") {
  if (type === "multipart") {
    const form = new FormData();
    form.set("List-Unsubscribe", "One-Click");
    return new Request(`http://localhost/api/email-action/${token}`, { method: "POST", body: form });
  }
  return new Request(`http://localhost/api/email-action/${token}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  });
}

async function notifyOf(householdId: string, userId: string) {
  const [m] = await db
    .select()
    .from(schema.membership)
    .where(and(eq(schema.membership.householdId, householdId), eq(schema.membership.userId, userId)));
  return m.notify;
}

async function makeToken(ctx: { householdId: string; userId: string; lotId: string }, action: "unsubscribe" | "consume") {
  const url = await createActionToken(
    db,
    { householdId: ctx.householdId, userId: ctx.userId, alertId: null, action, subjectId: action === "consume" ? ctx.lotId : null },
    new Date(),
  );
  return url.split("/").pop()!;
}

describe("tek tıkla abonelikten çıkış", () => {
  it("urlencoded ve multipart POST onaysız çıkış yapar; tekrar gönderim de 200 döner", async () => {
    const ctx = await makeAlertingHousehold(db);
    const token = await makeToken(ctx, "unsubscribe");

    const res = await POST(oneClick(token), ctxFor(token));
    expect(res.status).toBe(200);
    expect(await notifyOf(ctx.householdId, ctx.userId)).toMatchObject({ unsubscribed: true });

    // Posta sağlayıcısı yeniden dener: "kullanıldı" değil, yine başarılı.
    const again = await POST(oneClick(token, "multipart"), ctxFor(token));
    expect(again.status).toBe(200);
    // Kullanıcı ayarlardan yeniden açtıktan sonra eski e-postadaki bağlantı yine çalışır.
    await db
      .update(schema.membership)
      .set({ notify: { unsubscribed: false } })
      .where(and(eq(schema.membership.householdId, ctx.householdId), eq(schema.membership.userId, ctx.userId)));
    expect((await previewEmailAction(db, token)).ok).toBe(true);
    expect((await POST(oneClick(token), ctxFor(token))).status).toBe(200);
    expect(await notifyOf(ctx.householdId, ctx.userId)).toMatchObject({ unsubscribed: true });
  });

  it("tek tıkla istek başka bir düğmeyi (tüketildi) tetikleyemez; normal form gönderimi çalışır", async () => {
    const ctx = await makeAlertingHousehold(db);
    const token = await makeToken(ctx, "consume");
    const refused = await POST(oneClick(token), ctxFor(token));
    expect(refused.status).toBe(410);
    const [l1] = await db.select().from(schema.lot).where(eq(schema.lot.id, ctx.lotId));
    expect(l1.status).toBe("active");

    const form = await POST(
      new Request(`http://localhost/api/email-action/${token}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" }),
      ctxFor(token),
    );
    expect(form.status).toBe(200);
    const [l2] = await db.select().from(schema.lot).where(eq(schema.lot.id, ctx.lotId));
    expect(l2.status).toBe("consumed");
  });

  it("abonelikten çıkma bağlantısı 180 gün geçerli; diğer düğmeler 7 gün", async () => {
    const ctx = await makeAlertingHousehold(db);
    const unsub = (await createActionToken(db, { householdId: ctx.householdId, userId: ctx.userId, alertId: null, action: "unsubscribe" }, NOW)).split("/").pop()!;
    const snooze = (await createActionToken(db, { householdId: ctx.householdId, userId: ctx.userId, alertId: null, action: "snooze7" }, NOW)).split("/").pop()!;

    const day30 = new Date(NOW.getTime() + 30 * DAY);
    expect((await previewEmailAction(db, unsub, day30)).ok).toBe(true);
    expect(await previewEmailAction(db, snooze, day30)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.expired });
    expect(await runEmailAction(db, unsub, new Date(NOW.getTime() + 179 * DAY))).toEqual({ ok: true, action: "unsubscribe" });
    expect(await runEmailAction(db, unsub, new Date(NOW.getTime() + 181 * DAY))).toMatchObject({ ok: false, reason: EMAIL_ACTION_ERROR.expired });
  });
});
