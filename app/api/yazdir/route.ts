/**
 * GET /api/yazdir?tur=envanter|canta|aile-karti — kağıt yedek (A4 PDF). Oturum ve hane üyeliği gerekir
 * (izleyici de yazdırabilir). Dosya adı Türkçe (UTF-8 `filename*`), eski tarayıcılar için ASCII karşılığıyla.
 */
import type { NextRequest } from "next/server";
import { AuthError, assertMember, type MemberContext } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { buildFamilyCardDocument, buildGoBagDocument, buildInventoryDocument } from "@/lib/print/documents";
import { contentDisposition } from "@/lib/print/filename";
import { renderPdf } from "@/lib/print/pdf";
import { getFamilyCard, getQuakeContext } from "@/lib/services/family-card";
import { loadGoBagPrint, loadHouseholdModel, loadInventoryPrint } from "@/lib/services/print";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const KINDS = ["envanter", "canta", "aile-karti"] as const;
type Kind = (typeof KINDS)[number];

const FILE_STEM: Record<Kind, string> = { envanter: "envanter", canta: "acil-çanta", "aile-karti": "aile-acil-durum-kartı" };

function text(status: number, message: string) {
  return new Response(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
}

async function build(kind: Kind, ctx: MemberContext, today: string) {
  const householdName = ctx.household.name;
  if (kind === "envanter") {
    return buildInventoryDocument({ householdName, printedOn: today, locations: await loadInventoryPrint(db, ctx.householdId) });
  }
  if (kind === "canta") {
    const model = await loadHouseholdModel(db, ctx.householdId);
    const bag = await loadGoBagPrint(db, model, today);
    return buildGoBagDocument({ householdName, printedOn: today, ...bag });
  }
  const [card, quake] = await Promise.all([getFamilyCard(db, ctx.householdId), getQuakeContext(db, ctx.householdId)]);
  return buildFamilyCardDocument({ householdName, printedOn: today, card, quake });
}

export async function GET(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get("tur");
  if (!kind || !(KINDS as readonly string[]).includes(kind)) return text(400, "Belge türü: envanter, canta ya da aile-karti.");
  let ctx: MemberContext;
  try {
    ctx = await assertMember("viewer");
  } catch (err) {
    if (err instanceof AuthError) return text(err.status, err.message);
    throw err;
  }
  const today = todayInTz(ctx.household.timezone);
  try {
    const pdf = await renderPdf(await build(kind as Kind, ctx, today));
    const filename = `kiler-${FILE_STEM[kind as Kind]}-${ctx.household.name}-${today}.pdf`;
    return new Response(new Uint8Array(pdf), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(filename),
        "Content-Length": String(pdf.length),
      },
    });
  } catch (err) {
    console.error("[yazdir]", kind, err);
    return text(500, "Belge hazırlanamadı. Tekrar deneyin.");
  }
}
