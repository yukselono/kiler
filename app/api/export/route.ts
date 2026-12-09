/**
 * GET /api/export?format=xlsx|csv[&plan=<id>] — hanenin verisini indirir (SPEC §5.11, §12).
 * xlsx: Liste + Lotlar + Siparişler sayfaları; csv: yalnızca Liste (UTF-8 BOM, `;` ayraç).
 */
import { and, eq } from "drizzle-orm";
import { AuthError, assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { plan as planTable } from "@/lib/db/schema";
import { collectExportData } from "@/lib/export/collect";
import { buildExportCsv, buildExportWorkbook } from "@/lib/export/xlsx";

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function asciiName(s: string) {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  return s
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c] ?? c)
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export async function GET(request: Request) {
  let ctx;
  try {
    ctx = await assertMember("viewer");
  } catch (err) {
    if (err instanceof AuthError) return fail(err.status, err.message);
    throw err;
  }
  const url = new URL(request.url);
  const format = url.searchParams.get("format") ?? "xlsx";
  if (format !== "xlsx" && format !== "csv") return fail(400, "Biçim xlsx ya da csv olmalı.");
  let planId = url.searchParams.get("plan") || undefined;
  if (planId) {
    const [p] = await db
      .select({ id: planTable.id })
      .from(planTable)
      .where(and(eq(planTable.id, planId), eq(planTable.householdId, ctx.householdId)));
    if (!p) return fail(404, "Plan bulunamadı.");
    planId = p.id;
  }

  const today = todayInTz(ctx.household.timezone);
  const data = await collectExportData(db, ctx.householdId, today, planId);
  const base = `kiler-${asciiName(ctx.household.name) || "hane"}-${today}`;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

  if (format === "csv") {
    return new Response(buildExportCsv(data), {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.csv"` },
    });
  }
  const buf = await buildExportWorkbook(data);
  return new Response(new Uint8Array(buf), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${base}.xlsx"`,
    },
  });
}
