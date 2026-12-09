/**
 * GET /api/export/personal — "Kişisel verilerim (JSON)" (KVKK md. 11).
 * Yalnızca oturumdaki kullanıcının kendi verisi ve üyesi olduğu haneler (lib/export/personal.ts).
 */
import { getCurrentUser } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { collectPersonalData } from "@/lib/export/personal";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Oturum açmanız gerekiyor." }, { status: 401, headers: NO_STORE });

  const data = await collectPersonalData(db, user.id);
  return new Response(`${JSON.stringify(data, null, 2)}\n`, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="kiler-kisisel-verilerim-${todayInTz()}.json"`,
    },
  });
}
