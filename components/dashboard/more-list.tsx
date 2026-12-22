/** Panonun altındaki "Daha fazlası" listesi: bağlantı satırları ve yerinde açılan bölümler. */
import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const row = "flex min-h-16 w-full items-center gap-3 px-4 py-2.5 hover:bg-muted focus-visible:-outline-offset-2 lg:px-6";

function RowText({ icon: Icon, title, note }: { icon: LucideIcon; title: string; note?: string | null }) {
  return (
    <>
      <Icon className="size-6 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {note ? <span className="block text-sm [overflow-wrap:anywhere] text-muted-foreground">{note}</span> : null}
      </span>
    </>
  );
}

/** `plain`: düz `<a>`; çevrimdışı önbellekten açılan sayfalar ve indirilen dosyalar için (app/sw.ts). */
export function MoreLink({ href, plain, ...text }: { href: string; plain?: boolean; icon: LucideIcon; title: string; note?: string | null }) {
  const inner = (
    <>
      <RowText {...text} />
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </>
  );
  return (
    <li>
      {plain ? (
        <a href={href} className={row}>
          {inner}
        </a>
      ) : (
        <Link href={href} className={row}>
          {inner}
        </Link>
      )}
    </li>
  );
}

export function MoreDetails({ children, ...text }: { children: ReactNode; icon: LucideIcon; title: string; note?: string | null }) {
  return (
    <li>
      <details className="group">
        <summary className={`${row} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
          <RowText {...text} />
          <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="px-4 pt-2 pb-6 lg:px-6">{children}</div>
      </details>
    </li>
  );
}

export function MoreList({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="daha-fazlasi">
      <h2 id="daha-fazlasi" className="mb-3 px-1 text-[1.1875rem] font-semibold tracking-tight">
        Daha fazlası
      </h2>
      <ul className="divide-y overflow-hidden rounded-[1.375rem] bg-card dark:border">{children}</ul>
    </section>
  );
}
