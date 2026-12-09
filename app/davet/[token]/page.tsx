import { CircleAlert, Clock, MailWarning, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { AcceptInviteButton } from "@/components/settings/accept-invite-button";
import { ROLE_DESCRIPTION } from "@/components/settings/roles";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { Button } from "@/components/ui/button";
import { getMemberships, requireUser } from "@/lib/dal";
import { DEFAULT_TZ } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { roleLabel } from "@/lib/i18n/tr";
import {
  getInvitePreview,
  INVITE_TTL_DAYS,
  type InvitePreview,
  looksLikeInviteToken,
  maskEmail,
} from "@/lib/services/invites";

export const metadata: Metadata = {
  title: "Hane daveti",
  robots: { index: false, follow: false },
  // Davet bağlantısı (token) başka sitelere Referer ile gitmesin
  referrer: "no-referrer",
};

export default function InvitePage({ params }: PageProps<"/davet/[token]">) {
  return (
    <main className="pt-safe mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 pb-10 pt-6">
      <Suspense fallback={<PageSkeleton title="Hane daveti" />}>
        <Invite params={params} />
      </Suspense>
    </main>
  );
}

const expiryFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: DEFAULT_TZ,
});

async function Invite({ params }: { params: PageProps<"/davet/[token]">["params"] }) {
  const { token } = await params;
  if (!looksLikeInviteToken(token)) {
    // Biçimi bozuk bağlantı: giriş istemeden söyle (bağlantı yanlış kopyalanmış olabilir)
    return <InviteProblem preview={{ status: "invalid" }} hasHousehold={false} />;
  }
  const user = await requireUser(`/davet/${token}`);
  const [preview, memberships] = await Promise.all([
    getInvitePreview(db, token, { userId: user.id }),
    getMemberships(user.id),
  ]);
  const hasHousehold = memberships.length > 0;

  if (preview.status === "used" && preview.acceptedByViewer && preview.memberRole) {
    return (
      <Shell icon={<Users className="size-7" aria-hidden />} title="Bu daveti zaten kabul ettiniz">
        <p className="text-muted-foreground">
          <span className="font-medium text-foreground">{preview.householdName}</span> hanesinin üyesisiniz (
          {roleLabel[preview.memberRole]}).
        </p>
        <Actions>
          <AcceptInviteButton token={token} label="Haneye git" />
        </Actions>
      </Shell>
    );
  }
  if (preview.status !== "valid") return <InviteProblem preview={preview} hasHousehold={hasHousehold} />;

  const role = preview.role ?? "viewer";
  const emailMismatch = !!preview.email && preview.email.toLowerCase() !== user.email.toLowerCase();
  const next = `/giris?next=${encodeURIComponent(`/davet/${token}`)}`;

  return (
    <Shell icon={<Users className="size-7" aria-hidden />} title={`${preview.householdName} hanesine davet`}>
      <p>
        {preview.inviterName ? (
          <>
            <span className="font-medium">{preview.inviterName}</span> sizi
          </>
        ) : (
          "Siz"
        )}{" "}
        Kiler&apos;de <span className="font-medium">{preview.householdName}</span> hanesine{" "}
        <span className="font-medium">{roleLabel[role]}</span> olarak{" "}
        {preview.inviterName ? "davet etti." : "davet edildiniz."}
      </p>
      <dl className="space-y-2 rounded-2xl border bg-card p-4 text-left text-sm">
        <div>
          <dt className="font-medium">{roleLabel[role]}</dt>
          <dd className="text-muted-foreground">{ROLE_DESCRIPTION[role]}</dd>
        </div>
        {preview.expiresAt ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clock className="size-4 shrink-0" aria-hidden />
            <dt className="sr-only">Son geçerlilik</dt>
            <dd>{expiryFormat.format(preview.expiresAt)} tarihine kadar geçerli</dd>
          </div>
        ) : null}
      </dl>

      {preview.memberRole ? (
        <p role="status" className="rounded-xl border bg-muted/40 p-3 text-left text-sm">
          Zaten bu hanenin üyesisiniz ({roleLabel[preview.memberRole]}). Rolünüz değişmez.
        </p>
      ) : null}

      {emailMismatch ? (
        <div role="alert" className="space-y-1 rounded-xl border border-warning/40 bg-warning/10 p-3 text-left text-sm">
          <p className="flex items-center gap-2 font-medium">
            <MailWarning className="size-4 shrink-0 text-warning" aria-hidden /> Davet başka bir e-posta adresine gönderildi
          </p>
          <p className="text-muted-foreground">
            Bu davet yalnızca <span className="break-all font-medium text-foreground">{maskEmail(preview.email!)}</span>{" "}
            adresiyle kabul edilebilir; siz <span className="break-all font-medium text-foreground">{user.email}</span> ile
            giriş yaptınız. Çıkış yapıp davetin gönderildiği adresle giriş yapın. Bağlantı size yanlışlıkla iletildiyse
            hane sahibinden kendi adresinize yeni bir davet isteyin.
          </p>
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Katıldığınızda hanenin stok, plan ve konum bilgilerini görürsünüz; diğer üyeler de adınızı ve e-posta adresinizi
        görür. Bildirim tercihleriniz size özeldir.
      </p>

      <Actions>
        {emailMismatch ? (
          // Kabul sunucuda da reddedilir (lib/services/invites.ts → email_mismatch); düğme hiç gösterilmez.
          <SignOutButton variant="outline" label="Çıkış yap ve davet edilen adresle giriş yap" redirectTo={next} />
        ) : (
          <AcceptInviteButton token={token} label={preview.memberRole ? "Haneye git" : "Daveti kabul et"} />
        )}
        <Button asChild variant="ghost" className="h-12 w-full">
          <Link href={hasHousehold ? "/pano" : "/kurulum"}>Şimdi değil</Link>
        </Button>
      </Actions>
    </Shell>
  );
}

const PROBLEM: Record<Exclude<InvitePreview["status"], "valid">, { title: string; body: (p: InvitePreview) => string }> = {
  invalid: {
    title: "Davet bağlantısı geçersiz",
    body: () =>
      "Bağlantı eksik ya da hatalı kopyalanmış olabilir. Sizi davet eden kişiden bağlantıyı yeniden göndermesini isteyin.",
  },
  expired: {
    title: "Davetin süresi dolmuş",
    body: (p) =>
      `Davet bağlantıları ${INVITE_TTL_DAYS} gün geçerlidir; bu davetin süresi dolmuş ya da davet iptal edilmiş. ${
        p.inviterName ? `${p.inviterName} kişisinden` : "Hane sahibinden"
      } yeni bir davet isteyin.`,
  },
  used: {
    title: "Bu davet zaten kullanılmış",
    body: () =>
      "Her davet bağlantısı yalnızca bir kez kullanılabilir. Haneye katılmak istiyorsanız hane sahibinden yeni bir davet isteyin.",
  },
};

function InviteProblem({ preview, hasHousehold }: { preview: InvitePreview; hasHousehold: boolean }) {
  const status = preview.status === "valid" ? "invalid" : preview.status;
  const problem = PROBLEM[status];
  return (
    <Shell icon={<CircleAlert className="size-7" aria-hidden />} title={problem.title} tone="problem">
      {preview.householdName && status !== "invalid" ? (
        <p className="font-medium">{preview.householdName}</p>
      ) : null}
      <p className="text-muted-foreground">{problem.body(preview)}</p>
      <Actions>
        <Button asChild className="h-12 w-full">
          <Link href={hasHousehold ? "/pano" : "/kurulum"}>{hasHousehold ? "Panoya git" : "Kendi hanemi oluştur"}</Link>
        </Button>
      </Actions>
    </Shell>
  );
}

function Shell({
  icon,
  title,
  tone = "default",
  children,
}: {
  icon: ReactNode;
  title: string;
  tone?: "default" | "problem";
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="invite-title" className="space-y-5 text-center">
      <div
        className={
          tone === "problem"
            ? "mx-auto flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive"
            : "mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
        }
      >
        {icon}
      </div>
      <h1 id="invite-title" className="text-balance text-2xl font-semibold">
        {title}
      </h1>
      {children}
    </section>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="space-y-1 pt-2">{children}</div>;
}
