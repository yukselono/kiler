import { BellRing, CalendarClock, type LucideIcon, ShieldCheck, Users, ZapOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "@/components/app/logo";
import { GitHubMark, SOURCE_REPO_URL } from "@/components/app/project-links";
import { Button } from "@/components/ui/button";
import { signupMode } from "@/lib/security/otp-guard";

/**
 * Tanıtım sayfası (`/`). Oturum çerezi olan ziyaretçi buraya hiç gelmez: next.config.ts'teki yönlendirme onu
 * doğrudan /pano'ya gönderir. Sayfa çalışma zamanı verisi okumaz, derlemede statik üretilir (giriş sayfası gibi
 * kayıt kipi de derleme anındaki SIGNUP_MODE'dan okunur).
 */

export const metadata: Metadata = {
  title: { absolute: "Kiler — Ev acil durum stoğu ve son tüketim tarihi takibi" },
  description:
    "Hanenize göre acil durum stoğu hedefleri, son tüketim tarihi takibi, kesinti modu ve e-posta uyarıları. Telefonda, internet olmasa da çalışır.",
  alternates: { canonical: "/" },
};

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Users,
    title: "Hanenize göre hedefler",
    text: "Kişiler, yaşlar, evcil hayvanlar ve evin özelliklerine göre 3 günden 1 yıla kadar su, gıda, hijyen ve enerji hedefleri. Her hedefin yanında “neden bu kadar?” açıklaması var.",
  },
  {
    icon: CalendarClock,
    title: "Son tüketim tarihi takibi",
    text: "Her partinin miktarı, tarihi ve yeri ayrı tutulur. Dolaba yapıştırdığınız QR etiketini okutup tarihleri evde dolaşırken, internet olmasa da girersiniz.",
  },
  {
    icon: ZapOff,
    title: "Kesinti modu",
    text: "Elektrik, su ya da doğalgaz kesildiğinde neyi önce tüketeceğinizi ve stoğunuzun kaç gün yeteceğini gösterir. Telefonda çevrimdışı da açılır.",
  },
  {
    icon: BellRing,
    title: "E-posta uyarıları",
    text: "Tarihi yaklaşanlar, kritik eksikler, pil ve yangın tüpü bakımı, mevsim geçişleri. Acil olanlar hemen, diğerleri haftalık özetle gelir.",
  },
];

const textLink =
  "inline-flex min-h-11 items-center rounded-md px-1 font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export default function LandingPage() {
  const inviteOnly = signupMode() === "invite";
  return (
    <div className="pt-safe-2 pb-safe mx-auto flex min-h-dvh max-w-3xl flex-col px-4">
      <header className="flex items-center justify-between gap-3 py-3">
        <Link href="/" className="inline-flex min-h-12 items-center gap-2 rounded-lg pr-2 text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <LogoMark className="h-10 w-auto" id="tanitim-ust-logo" />
          Kiler
        </Link>
        <Button asChild variant="outline" className="h-11 px-4">
          <Link href="/giris">Giriş yap</Link>
        </Button>
      </header>

      <main className="flex-1 space-y-10 pb-10 pt-2">
        <section aria-labelledby="tanitim-baslik" className="kiler-hero grid items-center gap-6 rounded-3xl border p-6 shadow-sm sm:grid-cols-[1fr_auto] sm:p-10">
          <div className="space-y-4">
            <p className="text-sm font-medium text-foreground/75">Evinizin acil durum kileri</p>
            <h1 id="tanitim-baslik" className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Deprem çantası hazır mı, konservelerin tarihi geçti mi? Kiler sizin yerinize hatırlar.
            </h1>
            <p className="text-pretty text-foreground/80">
              Hanenize göre ne kadar su, gıda ve malzeme gerektiğini hesaplar; evdeki stoğu son tüketim tarihleriyle takip
              eder, eksikleri ve yaklaşan tarihleri e-postayla haber verir.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild className="h-12 px-6 text-base">
                <Link href="/giris">Giriş yap</Link>
              </Button>
              {inviteOnly ? null : (
                <Button asChild variant="outline" className="h-12 px-6 text-base">
                  <Link href="/giris">Hesap aç</Link>
                </Button>
              )}
            </div>
            <p className="text-sm text-foreground/75">
              {inviteOnly
                ? "Kiler şu an yalnızca davetle açılıyor. Size gelen davet bağlantısını açarak katılabilirsiniz."
                : "Şifre gerekmez: e-postanıza gelen tek kullanımlık kodla girersiniz. Hesap ilk girişte açılır."}
            </p>
          </div>
          <LogoMark animated className="order-first mx-auto h-32 w-auto sm:order-none sm:h-52" id="tanitim-logo" />
        </section>

        <section aria-labelledby="ozellikler" className="space-y-4">
          <h2 id="ozellikler" className="text-xl font-semibold tracking-tight">
            Kiler neler yapar?
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="space-y-2 rounded-2xl border bg-card p-5 shadow-xs">
                <span className="flex size-10 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                  <Icon className="size-5" aria-hidden />
                </span>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="gizlilik-notu" className="flex gap-4 rounded-2xl border bg-card p-5">
          <ShieldCheck className="mt-0.5 size-6 shrink-0 text-success" aria-hidden />
          <div className="space-y-2">
            <h2 id="gizlilik-notu" className="font-semibold">
              Verileriniz sizin
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Kiler reklam göstermez, verilerinizi satmaz ve profil çıkarmak için kullanmaz. Hane üyeleri için gerçek ad ya da ilaç adı
              istemez; sağlıkla ilgili alanlar isteğe bağlıdır. Verilerinizi istediğiniz an dışa aktarabilir ya da
              hesabınızı silebilirsiniz.
            </p>
            <Link href="/gizlilik" className={`${textLink} -mx-1 text-sm text-primary`}>
              Gizlilik ve KVKK aydınlatma metni
            </Link>
          </div>
        </section>
      </main>

      <footer className="space-y-2 border-t py-6 text-sm text-muted-foreground">
        <p className="text-xs leading-relaxed">
          Öneriler genel hazırlık amaçlıdır; tıbbi ya da beslenme tavsiyesi değildir. Bebek maması ve ilaçlar için ürün
          etiketine, doktorunuza ya da eczacınıza danışın.
        </p>
        <nav aria-label="Alt bağlantılar" className="flex flex-wrap gap-x-4">
          <Link href="/gizlilik" className={textLink}>
            Gizlilik ve KVKK
          </Link>
          <Link href="/giris" className={textLink}>
            Giriş yap
          </Link>
          <a href={SOURCE_REPO_URL} target="_blank" rel="noopener noreferrer" className={`${textLink} inline-flex items-center gap-1.5`}>
            <GitHubMark className="size-4" />
            Açık kaynak
          </a>
        </nav>
      </footer>
    </div>
  );
}
