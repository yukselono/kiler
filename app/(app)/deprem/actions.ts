"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { QuakeError, type QuakeCheckinStatus, setQuakeCheckin } from "@/lib/services/quake";

const schema = z.object({ quakeId: z.string().min(3, "Deprem seçilmedi.").max(120), status: z.enum(["safe", "help"]) });

/** "İyiyim / Yardım lazım": her üye (izleyici dahil) kendi durumunu bildirir; diğer üyelere bildirim gider. */
export async function quakeCheckinAction(quakeId: string, status: QuakeCheckinStatus): Promise<ActionResult<{ notified: number }>> {
  return runAction(async () => {
    const ctx = await assertMember("viewer");
    const input = schema.parse({ quakeId, status });
    const r = await setQuakeCheckin(db, ctx.householdId, ctx.user.id, input.quakeId, input.status).catch((e: unknown) => {
      throw e instanceof QuakeError ? new UserError(e.message) : e;
    });
    refresh();
    return { notified: r.notified };
  });
}
