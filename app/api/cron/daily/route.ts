import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { runDaily } from "@/lib/services/cron";

/**
 * Günlük iş. Vercel Cron GET ile `Authorization: Bearer ${CRON_SECRET}` gönderir; GitHub Actions ya da
 * başka bir zamanlayıcı POST kullanabilir (SPEC §12).
 */
function authorized(req: Request) {
  if (!env.cronSecret) return false;
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${env.cronSecret}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!authorized(req)) {
    return Response.json({ error: env.cronSecret ? "Yetkisiz." : "CRON_SECRET tanımlı değil." }, { status: 401 });
  }
  const summary = await runDaily(db, new Date());
  return Response.json(summary, { status: summary.errors.length ? 207 : 200 });
}

export const GET = handle;
export const POST = handle;
