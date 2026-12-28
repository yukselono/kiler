import type { ReactNode } from "react";
import { Button, Column, Link, Row, Section, Text } from "react-email";
import { type DigestUse, digestPreview, type EmailTile, type EmailUseGroup, type EmailUseRow } from "@/lib/email/digest";
import { formatNumber } from "@/lib/i18n/tr";
import { buttonStyle, colors, EmailLayout, headingStyle, secondaryButtonStyle, sectionHeadingStyle, smallStyle, textStyle, TileRow } from "./layout";

export interface EmailAction {
  label: string;
  href: string;
}

/** Ad solda, miktar sağda */
export interface EmailLine {
  label: string;
  value: string;
  note?: string | null;
}

export interface EmailAlertItem {
  title: string;
  message: string | null;
  severity: "critical" | "high" | "medium" | "low";
  actions: EmailAction[];
  /** Tarihli uyarıda kalan süre */
  tile?: EmailTile;
  lines?: EmailLine[];
}

const hairline = `1px solid ${colors.border}`;

function Lines({ lines }: { lines: EmailLine[] }) {
  return lines.map((l, i) => (
    <Row key={`${l.label}${i}`}>
      <Column style={{ padding: "10px 12px 10px 0", verticalAlign: "top", borderTop: i ? hairline : undefined }}>
        <Text style={{ ...textStyle, margin: 0 }}>{l.label}</Text>
        {l.note ? <Text style={smallStyle}>{l.note}</Text> : null}
      </Column>
      <Column align="right" style={{ padding: "10px 0", verticalAlign: "top", whiteSpace: "nowrap", borderTop: i ? hairline : undefined }}>
        <Text style={{ ...textStyle, color: colors.muted, margin: 0, textAlign: "right" }}>{l.value}</Text>
      </Column>
    </Row>
  ));
}

function AlertBody({ item }: { item: EmailAlertItem }) {
  return (
    <>
      <Text style={{ ...textStyle, fontSize: 16, fontWeight: 700, color: item.severity === "critical" ? colors.danger : colors.text, margin: "0 0 2px" }}>{item.title}</Text>
      {item.message ? <Text style={{ ...smallStyle, whiteSpace: "pre-line" }}>{item.message}</Text> : null}
    </>
  );
}

function AlertBlock({ item, first }: { item: EmailAlertItem; first: boolean }) {
  return (
    <>
      {item.tile ? (
        <TileRow tile={item.tile} first={first}>
          <AlertBody item={item} />
        </TileRow>
      ) : (
        <Row>
          <Column style={{ padding: "12px 0", borderTop: first ? undefined : hairline }}>
            <AlertBody item={item} />
          </Column>
        </Row>
      )}
      {item.lines?.length ? <Lines lines={item.lines} /> : null}
      {item.actions.length ? (
        <Row>
          <Column style={{ padding: "12px 0 4px" }}>
            {item.actions.map((a, i) => (
              <span key={a.href}>
                <Button href={a.href} style={{ ...(i === 0 ? buttonStyle : secondaryButtonStyle), margin: "0 8px 8px 0" }}>
                  {a.label}
                </Button>{" "}
              </span>
            ))}
          </Column>
        </Row>
      ) : null}
    </>
  );
}

/** Anlık uyarı e-postası (SPEC §7.4). Aynı çalıştırmadaki tüm anlık uyarılar tek e-postada. */
export function InstantAlertEmail({
  householdName,
  items,
  appUrl,
  settingsUrl,
  unsubscribeUrl,
}: {
  householdName: string;
  items: EmailAlertItem[];
  appUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}) {
  const preview = items.length === 1 ? items[0].title : `${items.length} yeni uyarı: ${items[0].title}`;
  return (
    <EmailLayout
      preview={preview}
      footerLinks={[
        { label: "Bildirim ayarları", href: settingsUrl },
        { label: "Abonelikten çık", href: unsubscribeUrl },
      ]}
    >
      <Text style={{ ...headingStyle, margin: 0 }}>{items.length === 1 ? "Yeni uyarı" : `${items.length} yeni uyarı`}</Text>
      <Text style={{ ...smallStyle, margin: "0 0 8px" }}>{householdName}</Text>
      <Section>
        {items.map((it, i) => (
          <AlertBlock key={i} item={it} first={i === 0} />
        ))}
      </Section>
      <Text style={{ ...smallStyle, margin: "12px 0 0" }}>
        Düğmeler tek kullanımlıktır ve 7 gün geçerlidir.{" "}
        <Link href={appUrl} style={{ color: colors.accent, textDecoration: "underline" }}>
          Uygulamada aç
        </Link>
      </Text>
    </EmailLayout>
  );
}

export interface DigestSection {
  title: string;
  items?: EmailAlertItem[];
  lines?: EmailLine[];
  more?: number;
}

/** "Kaç gün dayanırız?" (plan başına) */
export interface DigestAutonomy {
  plan: string;
  planDays: number;
  days: number | null;
  /** İlk biten kaynak: "su" */
  limiting: string | null;
  reason: string;
}

function Block({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "28px 0 0" }}>
      <Text style={sectionHeadingStyle}>{title}</Text>
      {sub ? <Text style={smallStyle}>{sub}</Text> : null}
      {children}
    </Section>
  );
}

const More = ({ n, what }: { n?: number; what: string }) => (n ? <Text style={{ ...smallStyle, padding: "4px 0 0" }}>{`ve ${n} ${what} daha`}</Text> : null);

/** "250 g" satır sonunda bölünmesin */
const keepUnits = (s: string) => s.replace(/(\d) (?=(?:g|gr|kg|ml|cl|L|lt)\b)/gi, "$1\u00a0");

function UseRows({ rows, baseUrl }: { rows: EmailUseRow[]; baseUrl: string }) {
  return rows.map((r, i) => (
    <TileRow key={r.lotId} tile={r.tile} first={i === 0}>
      <Text style={{ ...textStyle, fontSize: 16, fontWeight: 700, margin: 0 }}>
        <Link href={`${baseUrl}/envanter/${r.lotId}`} style={{ color: colors.text, textDecoration: "none" }}>
          {keepUnits(r.title)}
        </Link>
      </Text>
      <Text style={smallStyle}>{r.detail}</Text>
      <Text style={{ ...smallStyle, whiteSpace: "pre-line" }}>{r.date}</Text>
      {r.note ? <Text style={{ ...smallStyle, color: colors.text, fontWeight: 600 }}>{r.note}</Text> : null}
    </TileRow>
  ));
}

function UseGroup({ group, title, sub, baseUrl }: { group: EmailUseGroup; title: string; sub?: string; baseUrl: string }) {
  if (!group.rows.length) return null;
  return (
    <Block title={title} sub={sub}>
      <UseRows rows={group.rows} baseUrl={baseUrl} />
      <More n={group.more} what="ürün" />
    </Block>
  );
}

const pct = (v: number) => `%${Math.round(v * 100)}`;

function Bar({ ratio }: { ratio: number }) {
  const w = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  return (
    <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0} aria-hidden style={{ margin: "8px 0", borderCollapse: "separate" }}>
      <tbody>
        <tr>
          {w > 0 ? <td width={`${w}%`} height={8} style={{ height: 8, lineHeight: "8px", fontSize: 1, backgroundColor: colors.accent, borderRadius: 4 }} /> : null}
          {w < 100 ? <td height={8} style={{ height: 8, lineHeight: "8px", fontSize: 1, backgroundColor: colors.track, borderRadius: 4 }} /> : null}
        </tr>
      </tbody>
    </table>
  );
}

function Stat({ label, value, ratio, notes }: { label: string; value: string; ratio: number; notes: (string | null)[] }) {
  return (
    <>
      <Text style={smallStyle}>{label}</Text>
      <Text style={{ fontSize: 24, lineHeight: "30px", fontWeight: 700, color: colors.text, margin: 0 }}>{value}</Text>
      <Bar ratio={ratio} />
      {notes.map((n) => (n ? <Text key={n} style={{ ...smallStyle, fontSize: 13, lineHeight: "18px" }}>{n}</Text> : null))}
    </>
  );
}

function Stats({ score, criticalScore, delta, autonomy }: { score: number | null; criticalScore: number | null; delta: number | null; autonomy?: DigestAutonomy }) {
  const points = delta === null ? 0 : Math.round(delta * 100);
  const cells: ReactNode[] = [];
  if (score !== null) {
    cells.push(
      <Stat
        key="s"
        label="Hazırlık"
        value={pct(score)}
        ratio={score}
        notes={[points ? `Bu hafta ${points > 0 ? "+" : "−"}${Math.abs(points)} puan` : null, criticalScore !== null ? `Kritik kalemler ${pct(criticalScore)}` : null]}
      />,
    );
  }
  if (autonomy && autonomy.days !== null) {
    const enough = autonomy.days >= autonomy.planDays;
    cells.push(
      <Stat
        key="a"
        label="Dayanma süresi"
        value={autonomy.days > 365 ? "365+ gün" : `${formatNumber(autonomy.days, autonomy.days < 100 ? 1 : 0)} gün`}
        ratio={autonomy.days / autonomy.planDays}
        notes={[enough ? `${autonomy.planDays} günlük plana yetiyor` : `Plan ${autonomy.planDays} gün`, autonomy.limiting && !enough ? `İlk biten: ${autonomy.limiting}` : null]}
      />,
    );
  }
  if (!cells.length) return null;
  return (
    <Section style={{ margin: "28px 0 0", backgroundColor: colors.bg, borderRadius: 14 }}>
      <Row>
        {cells.map((c, i) => (
          <Column key={i} style={{ width: cells.length > 1 ? "50%" : "100%", padding: i ? "14px 16px 14px 8px" : cells.length > 1 ? "14px 8px 14px 16px" : "14px 16px", verticalAlign: "top" }}>
            {c}
          </Column>
        ))}
      </Row>
    </Section>
  );
}

function SectionView({ s }: { s: DigestSection }) {
  if (!s.items?.length && !s.lines?.length) return null;
  return (
    <Block title={s.title}>
      {s.items?.map((it, i) => (
        <AlertBlock key={i} item={it} first={i === 0} />
      ))}
      {s.lines?.length ? <Lines lines={s.lines} /> : null}
      <More n={s.more} what="kalem" />
    </Block>
  );
}

/** Haftalık özet: önce tüketilecekler, sonra hazırlık ve dayanma süresi, en sonda eksikler ve diğer uyarılar. */
export function DigestEmail({
  householdName,
  dateText,
  score,
  criticalScore,
  delta,
  use,
  urgent,
  sections,
  autonomy = [],
  baseUrl,
  settingsUrl,
  unsubscribeUrl,
}: {
  householdName: string;
  dateText: string;
  score: number | null;
  criticalScore: number | null;
  delta: number | null;
  use: DigestUse;
  /** Listenin de üstünde duran bölümler (deprem) */
  urgent: DigestSection[];
  sections: DigestSection[];
  /** İlk satır göstergede, öbür planlar altında yazıyla */
  autonomy?: DigestAutonomy[];
  baseUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}) {
  const main = autonomy[0]?.days != null ? autonomy[0] : undefined;
  const otherPlans = autonomy.filter((a) => a !== main);
  const hasNow = use.now.rows.length > 0;
  return (
    <EmailLayout
      preview={digestPreview(use, score)}
      footerLinks={[
        { label: "Bildirim ayarları", href: settingsUrl },
        { label: "Abonelikten çık", href: unsubscribeUrl },
      ]}
    >
      <Text style={{ ...headingStyle, margin: 0 }}>Haftalık özet</Text>
      <Text style={smallStyle}>
        {householdName} · {dateText}
      </Text>

      {urgent.map((s) => (
        <SectionView key={s.title} s={s} />
      ))}
      <UseGroup group={use.expired} title="Tarihi geçenler" baseUrl={baseUrl} />
      <UseGroup group={use.now} title="Şimdi bunları tüketin" sub="Tarihi dolmadan bitsin diye şimdi başlayın." baseUrl={baseUrl} />
      {use.next.length ? (
        <Block title={hasNow ? "Sıradakiler" : "Önce bunları tüketin"} sub={hasNow ? undefined : "Acelesi olan ürün yok; sıra böyle."}>
          <UseRows rows={use.next} baseUrl={baseUrl} />
        </Block>
      ) : null}
      {hasNow || use.next.length || use.expired.rows.length ? (
        <Section style={{ margin: "8px 0 0" }}>
          <Button href={`${baseUrl}/envanter`} style={buttonStyle}>
            Envanteri aç
          </Button>
        </Section>
      ) : null}

      <Stats score={score} criticalScore={criticalScore} delta={delta} autonomy={main} />
      {otherPlans.map((a) => (
        <Text key={a.plan} style={{ ...smallStyle, padding: "8px 0 0" }}>
          {a.plan}: {a.reason}
        </Text>
      ))}

      <UseGroup group={use.replace} title="Yenisini alın" baseUrl={baseUrl} />
      {sections.map((s) => (
        <SectionView key={s.title} s={s} />
      ))}
      <Section style={{ margin: "24px 0 0" }}>
        <Button href={`${baseUrl}/pano`} style={secondaryButtonStyle}>
          Panoyu aç
        </Button>
      </Section>
    </EmailLayout>
  );
}
