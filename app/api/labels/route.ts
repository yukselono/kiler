/**
 * GET /api/labels — konum QR etiketleri (A4 PDF, SPEC §5.5 "Etiket yazdır"). Oturum ve hane üyeliği gerekir
 * (izleyici de yazdırabilir). İsteğe bağlı `?ids=<uuid>,<uuid>`: yalnızca seçilen konumlar.
 * QR içeriği `${APP_URL}/q/${qrToken}`; token yalnızca bu PDF'te yer alır, istemciye ayrıca gönderilmez.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, assertMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { locationQrUrl, renderLabelsPdf } from "@/lib/labels/pdf";
import { locationsForLabels } from "@/lib/services/settings";
import { markLabelsPrinted } from "@/lib/services/setup";

const NO_STORE = { "Cache-Control": "private, no-store" };
const idsSchema = z.array(z.uuid()).min(1).max(200);

function text(status: number, message: string) {
  return new Response(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(request: NextRequest) {
  let householdId: string;
  let householdName: string;
  try {
    const ctx = await assertMember("viewer");
    householdId = ctx.householdId;
    householdName = ctx.household.name;
  } catch (err) {
    if (err instanceof AuthError) return text(err.status, err.message);
    throw err;
  }

  const rawIds = request.nextUrl.searchParams.get("ids");
  let ids: string[] | undefined;
  if (rawIds !== null) {
    const parsed = idsSchema.safeParse([...new Set(rawIds.split(",").map((s) => s.trim()).filter(Boolean))]);
    if (!parsed.success) return text(400, "Geçersiz konum seçimi.");
    ids = parsed.data;
  }

  try {
    const locations = await locationsForLabels(db, householdId, ids);
    if (locations.length === 0) return text(404, "Yazdırılacak konum yok. Önce Ayarlar → Konumlar'dan konum ekleyin.");
    const pdf = await renderLabelsPdf(
      locations.map((l) => ({ name: l.name, url: locationQrUrl(env.appUrl, l.qrToken) })),
      { householdName },
    );
    // "İlk adımlar" kartı için; yazılamazsa etiket yine verilir.
    await markLabelsPrinted(db, householdId).catch((err: unknown) => console.error("[labels] yazdırma kaydı", err));
    return new Response(new Uint8Array(pdf), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="kiler-etiketler.pdf"',
        "Content-Length": String(pdf.length),
      },
    });
  } catch (err) {
    console.error("[labels]", err);
    return text(500, "Etiketler hazırlanamadı. Tekrar deneyin.");
  }
}
