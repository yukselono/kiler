import { Section, Text } from "react-email";
import { EmailLayout, colors, headingStyle, textStyle } from "./layout";

export function OtpEmail({ otp }: { otp: string }) {
  return (
    <EmailLayout preview={`Giriş kodunuz: ${otp}`}>
      <Text style={headingStyle}>Giriş kodunuz</Text>
      <Text style={textStyle}>Kiler&apos;e giriş yapmak için bu kodu kullanın. Kod 10 dakika geçerlidir.</Text>
      <Section style={{ backgroundColor: colors.bg, borderRadius: 10, padding: "16px", textAlign: "center", margin: "8px 0 16px" }}>
        <Text style={{ fontSize: 32, letterSpacing: 8, fontWeight: 700, color: colors.text, margin: 0, fontFamily: "monospace" }}>{otp}</Text>
      </Section>
      <Text style={{ ...textStyle, color: colors.muted, fontSize: 13 }}>
        Bu isteği siz yapmadıysanız e-postayı görmezden gelebilirsiniz.
      </Text>
    </EmailLayout>
  );
}
