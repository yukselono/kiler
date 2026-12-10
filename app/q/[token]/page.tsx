/**
 * Konum QR etiketi (SPEC §5.5, §16): `${APP_URL}/q/{qrToken}`. Giriş gerekir; belirteç yalnızca
 * kullanıcının hanelerinde aranır ve bulunan konumun turuna (`/tur/{konumId}`) yönlendirilir.
 * Konum kullanıcının başka bir hanesindeyse önce etkin hane değiştirilir. Tanınmayan etikette
 * hiçbir veri gösterilmez.
 */
import { Loader2, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { requireUser } from "@/lib/dal";
import { activeHouseholdId, findLabelForUser } from "./data";
import { SwitchHousehold } from "./switch-household";

export const metadata: Metadata = { title: "Konum etiketi", robots: { index: false, follow: false } };

export default function LabelPage({ params }: PageProps<"/q/[token]">) {
  return (
    <main className="pt-safe-10 mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 pb-10">
      <Suspense fallback={<Opening />}>
        <ResolveLabel params={params} />
      </Suspense>
    </main>
  );
}

function Opening() {
  return (
    <div className="flex flex-col items-center gap-3 text-center text-sm text-muted-foreground" role="status">
      <Loader2 className="size-8 animate-spin" aria-hidden />
      Etiket açılıyor…
    </div>
  );
}

async function ResolveLabel({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser(`/q/${encodeURIComponent(token)}`);
  const match = await findLabelForUser(user.id, token);
  if (!match) return <UnknownLabel />;
  if (match.householdId === (await activeHouseholdId(user.id))) redirect(`/tur/${match.locationId}`);
  return (
    <Card title="Etiket açılıyor">
      <SwitchHousehold token={token} householdName={match.householdName} locationName={match.locationName} />
    </Card>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-4 rounded-2xl border bg-card p-6 text-card-foreground shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted">
          <QrCode className="size-6" aria-hidden />
        </span>
        <h1 className="text-xl font-semibold">{title}</h1>
      </div>
      {children}
    </div>
  );
}

function UnknownLabel() {
  return (
    <Card title="Etiket tanınmadı">
      <p className="text-sm text-muted-foreground">
        Bu QR etiketi üye olduğunuz hanelerin hiçbir konumuyla eşleşmedi. Konum silinmiş, etiketi yenilenmiş ya da etiket başka bir haneye ait
        olabilir. Hane sahibinden davet isteyebilir ya da Ayarlar → Konumlar bölümünden yeni etiket yazdırabilirsiniz.
      </p>
      <div className="flex flex-col gap-2">
        <Link href="/tur" className="flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground">
          Tur moduna git
        </Link>
        <Link href="/pano" className="flex min-h-12 items-center justify-center rounded-xl border px-4 font-medium">
          Ana sayfa
        </Link>
      </div>
    </Card>
  );
}
