import type { ReactNode } from "react";
import { Body, Container, Head, Hr, Html, Link, Preview, Section, Text } from "react-email";
import { DISCLAIMER } from "@/lib/i18n/tr";

export const colors = {
  bg: "#f4effd",
  card: "#ffffff",
  text: "#221c3a",
  muted: "#5c5874",
  accent: "#6b4fc4",
  border: "#e5def5",
  danger: "#c0263f",
};

export function EmailLayout({
  preview,
  children,
  footerLinks,
}: {
  preview: string;
  children: ReactNode;
  footerLinks?: { label: string; href: string }[];
}) {
  return (
    <Html lang="tr">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: colors.bg, fontFamily: "Helvetica, Arial, sans-serif", margin: 0, padding: "24px 0" }}>
        <Container style={{ backgroundColor: colors.card, borderRadius: 12, padding: "24px", maxWidth: 560, border: `1px solid ${colors.border}` }}>
          <Text style={{ fontSize: 13, fontWeight: 700, color: colors.accent, letterSpacing: 1, margin: "0 0 12px" }}>KİLER</Text>
          {children}
          <Hr style={{ borderColor: colors.border, margin: "24px 0 12px" }} />
          {footerLinks && footerLinks.length > 0 ? (
            <Section>
              <Text style={{ fontSize: 12, color: colors.muted, margin: "0 0 8px" }}>
                {footerLinks.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 ? " · " : ""}
                    <Link href={l.href} style={{ color: colors.muted, textDecoration: "underline" }}>
                      {l.label}
                    </Link>
                  </span>
                ))}
              </Text>
            </Section>
          ) : null}
          <Text style={{ fontSize: 11, color: colors.muted, lineHeight: "16px", margin: 0 }}>{DISCLAIMER}</Text>
        </Container>
      </Body>
    </Html>
  );
}

export const textStyle = { fontSize: 15, lineHeight: "22px", color: colors.text, margin: "0 0 12px" } as const;
export const headingStyle = { fontSize: 20, lineHeight: "28px", fontWeight: 700, color: colors.text, margin: "0 0 12px" } as const;
export const buttonStyle = {
  backgroundColor: colors.accent,
  color: "#ffffff",
  borderRadius: 8,
  padding: "10px 14px",
  fontSize: 14,
  fontWeight: 600,
  textDecoration: "none",
  display: "inline-block",
} as const;
export const secondaryButtonStyle = {
  ...buttonStyle,
  backgroundColor: "#ffffff",
  color: colors.text,
  border: `1px solid ${colors.border}`,
} as const;
