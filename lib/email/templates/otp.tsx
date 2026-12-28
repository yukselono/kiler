import { Text } from "react-email";
import { CodeBox, colors, EmailLayout, headingStyle, textStyle } from "./layout";

export function OtpEmail({ otp }: { otp: string }) {
  return (
    <EmailLayout preview={`Giriş kodunuz: ${otp}`}>
      <Text style={headingStyle}>Giriş kodunuz</Text>
      <Text style={textStyle}>Kiler&apos;e giriş yapmak için bu kodu kullanın. Kod 10 dakika geçerlidir.</Text>
      <CodeBox code={otp} />
      <Text style={{ ...textStyle, color: colors.muted, fontSize: 14 }}>
        Bu isteği siz yapmadıysanız e-postayı görmezden gelebilirsiniz.
      </Text>
    </EmailLayout>
  );
}
