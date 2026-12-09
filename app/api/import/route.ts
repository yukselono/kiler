/**
 * POST /api/import — tablodan içe aktarma (SPEC §5.11, §12).
 *
 * multipart/form-data: `file` (.xlsx / .csv, en çok 4 MB), `dryRun` ("1" → yalnızca önizleme),
 * `options` (JSON: { foodDateType?, overrides? }), `planId` (hedeflerin yazılacağı plan), `locationId` (yeni lotlar).
 *
 * Onayda istemcinin gönderdiği plana güvenilmez: aynı dosya ve seçeneklerle plan sunucuda yeniden kurulur.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { AuthError, assertMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { location, plan as planTable } from "@/lib/db/schema";
import { applyImport, loadImportCatalog } from "@/lib/import/apply";
import { planImport } from "@/lib/import/plan";
import { ImportFileError, readImportFile } from "@/lib/import/xlsx";
import { evaluateHousehold } from "@/lib/services/alerts";

/** Dosya okuma, ZIP denetimi ve tek işlemde uygulama birkaç saniye sürebilir. */
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const NO_STORE = { "Cache-Control": "private, no-store" };
/** Form alanındaki kimlik: boş → null, geçersiz uuid → hata (veritabanına geçersiz uuid gitmesin). */
const optionalUuid = z.preprocess((v) => (v == null || v === "" ? null : v), z.uuid().nullable());

const optionsSchema = z
  .object({
    foodDateType: z.enum(["TETT", "STT"]).optional(),
    overrides: z
      .record(
        z.string().regex(/^\d+$/),
        z.object({ action: z.enum(["skip", "create"]).optional(), catalogSlug: z.string().max(120).optional() }),
      )
      .optional(),
  })
  .default({});

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "Bu istek kabul edilmedi.");

  let ctx;
  try {
    ctx = await assertMember("editor");
  } catch (err) {
    if (err instanceof AuthError) return fail(err.status, err.message);
    throw err;
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Dosya okunamadı. Lütfen .xlsx ya da .csv dosyası seçin.");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail(400, "Dosya seçilmedi.");
  if (file.size > MAX_BYTES) return fail(413, "Dosya çok büyük (en çok 4 MB).");

  let options: z.output<typeof optionsSchema>;
  try {
    const raw = form.get("options");
    options = optionsSchema.parse(typeof raw === "string" && raw ? JSON.parse(raw) : {});
  } catch {
    return fail(400, "İçe aktarma seçenekleri geçersiz.");
  }
  const dryRun = ["1", "true"].includes(String(form.get("dryRun") ?? ""));

  let parsed;
  try {
    parsed = await readImportFile(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (err) {
    if (err instanceof ImportFileError) return fail(400, err.message);
    console.error("[import] dosya okunamadı", err);
    return fail(400, "Dosya okunamadı. Google Sheets'ten Dosya → İndir → Microsoft Excel (.xlsx) ile indirip tekrar deneyin.");
  }

  const catalog = await loadImportCatalog(db, ctx.householdId);
  const overrides = Object.fromEntries(Object.entries(options.overrides ?? {}).map(([k, v]) => [Number(k), v]));
  const importPlan = planImport({
    listRows: parsed.listRows,
    orderRows: parsed.orderRows,
    lotRows: parsed.lotRows,
    catalog,
    ignoredRows: parsed.ignoredRows,
    warnings: parsed.warnings,
    options: { foodDateType: options.foodDateType, overrides },
  });

  const fileInfo = {
    name: file.name,
    format: parsed.format,
    listSheet: parsed.listSheet,
    ordersSheet: parsed.ordersSheet,
    lotsSheet: parsed.lotsSheet ?? null,
    listHeaderRow: parsed.listHeaderRow,
  };
  if (dryRun) return Response.json({ file: fileInfo, plan: importPlan }, { headers: NO_STORE });

  // Hedef planı ve konum haneye ait mi?
  const planParsed = optionalUuid.safeParse(form.get("planId"));
  if (!planParsed.success) return fail(400, "Hedeflerin yazılacağı plan bulunamadı.");
  const planId = planParsed.data;
  const [targetPlan] = planId
    ? await db
        .select({ id: planTable.id })
        .from(planTable)
        .where(and(eq(planTable.id, planId), eq(planTable.householdId, ctx.householdId)))
    : [];
  if (!targetPlan) return fail(400, "Hedeflerin yazılacağı plan bulunamadı.");
  const locationParsed = optionalUuid.safeParse(form.get("locationId"));
  if (!locationParsed.success) return fail(400, "Seçilen konum bulunamadı.");
  const locationId = locationParsed.data;
  if (locationId) {
    const [loc] = await db
      .select({ id: location.id })
      .from(location)
      .where(and(eq(location.id, locationId), eq(location.householdId, ctx.householdId)));
    if (!loc) return fail(400, "Seçilen konum bulunamadı.");
  }

  const today = todayInTz(ctx.household.timezone);
  let report;
  try {
    report = await applyImport(
      db,
      { householdId: ctx.householdId, userId: ctx.user.id, planId: targetPlan.id, today, defaultLocationId: locationId },
      importPlan,
    );
  } catch (err) {
    console.error("[import] uygulanamadı", err);
    return fail(500, "İçe aktarma tamamlanamadı; hiçbir değişiklik yapılmadı. Lütfen tekrar deneyin.");
  }

  // Hedefler ve uyarılar yeni stokla güncellensin (başarısız olsa da içe aktarma geçerli).
  try {
    await evaluateHousehold(db, ctx.householdId, { today });
  } catch (err) {
    console.error("[import] değerlendirme başarısız", err);
  }
  return Response.json({ file: fileInfo, report }, { headers: NO_STORE });
}
