"use server";

import { refresh } from "next/cache";
import { type ActionResult, runAction, UserError } from "@/lib/actions/result";
import { LabelReadError, labelModel } from "@/lib/ai/label";
import { matchPaste } from "@/lib/ai/paste";
import { aiEnabled, checkAiQuota, recordAiUsage } from "@/lib/ai/quota";
import { assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { matchByName, type PasteLot, type PasteMatch } from "@/lib/paste/match";
import { parsePaste, PASTE_MAX_CHARS, type PasteLine } from "@/lib/paste/parse";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { catalogOptions } from "@/lib/services/catalog-options";
import { applyPaste, type PasteApplyInput, type PasteApplyResult, PasteError, pasteLots } from "@/lib/services/paste";

export interface PasteReading {
  rows: (PasteLine & PasteMatch)[];
  skipped: string[];
  truncated: boolean;
  lots: PasteLot[];
  /** false: yapay zekâ kapalı, meşgul ya da hakkı dolu; yalnızca ad benzerliğiyle eşleşti */
  ai: boolean;
}

/** Yapıştırılan notu okur ve kayıtlarla eşleştirir. Hiçbir şey yazmaz (yapay zekâ kullanım kaydı dışında). */
export async function readPasteAction(text: string): Promise<ActionResult<PasteReading>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    if (typeof text !== "string" || !text.trim()) throw new UserError("Önce notunuzu yapıştırın.");
    const today = todayInTz(ctx.household.timezone);
    const parsed = parsePaste(text.slice(0, PASTE_MAX_CHARS + 1), today);
    if (!parsed.lines.length) throw new UserError("Notta ürün satırı bulunamadı. Her satıra bir ürün, miktarı ve tarihi yazın.");

    const [lots, options] = await Promise.all([pasteLots(db, ctx.householdId, today), catalogOptions(db, ctx.householdId)]);
    const catalog = options.filter((c) => c.category !== "Yapılacak").map(({ id, slug, name, category }) => ({ id, slug, name, category }));
    const matches = await matchWithAi(ctx.householdId, ctx.user.id, { lines: parsed.lines, lots, catalog, today });
    const final = matches ?? matchByName(parsed.lines, lots, catalog);
    return { rows: parsed.lines.map((l, i) => ({ ...l, ...final[i] })), skipped: parsed.skipped, truncated: parsed.truncated, lots, ai: !!matches };
  });
}

/** Yapay zekâ kullanılamıyorsa null: ekran yine çalışır, eşleşmeler ad benzerliğinden gelir. */
async function matchWithAi(householdId: string, userId: string, input: Omit<Parameters<typeof matchPaste>[0], "model" | "client">): Promise<PasteMatch[] | null> {
  if (!aiEnabled()) return null;
  const burst = await consumeRateLimit(db, `ai-label:m:${userId}`, { windowMs: 60_000, max: 6 });
  if (!burst.allowed || !(await checkAiQuota(db, householdId)).ok) return null;
  const model = labelModel();
  const record = (u: { model: string; inputTokens: number; outputTokens: number }, ok: boolean) =>
    recordAiUsage(db, { householdId, userId, kind: "paste", model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, ok }).catch((err) =>
      console.error("[nottan-guncelle] kullanım kaydı", err),
    );
  try {
    const { matches, ...usage } = await matchPaste({ ...input, model });
    await record(usage, true);
    return matches;
  } catch (err) {
    // Notun içeriği günlüğe yazılmaz
    console.error("[nottan-guncelle] eşleştirme", err instanceof Error ? err.name : "hata");
    await record(err instanceof LabelReadError ? err.usage : { model, inputTokens: 0, outputTokens: 0 }, false);
    return null;
  }
}

export async function applyPasteAction(input: PasteApplyInput): Promise<ActionResult<PasteApplyResult>> {
  return runAction(async () => {
    const ctx = await assertMember("editor");
    const result = await applyPaste(db, ctx.householdId, ctx.user.id, input).catch((e: unknown) => {
      throw e instanceof PasteError ? new UserError(e.message) : e;
    });
    refresh();
    return result;
  });
}
