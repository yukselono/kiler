import { Button, Text } from "react-email";
import { EmailLayout, buttonStyle, colors, headingStyle, textStyle } from "./layout";

export function InviteEmail({
  householdName,
  inviterName,
  roleLabel,
  url,
}: {
  householdName: string;
  inviterName: string;
  roleLabel: string;
  url: string;
}) {
  return (
    <EmailLayout preview={`${inviterName} sizi "${householdName}" hanesine davet etti`}>
      <Text style={headingStyle}>Haneye davet</Text>
      <Text style={textStyle}>
        {inviterName}, sizi Kiler&apos;deki <strong>{householdName}</strong> hanesine <strong>{roleLabel}</strong> olarak davet etti.
        Birlikte stoğu güncelleyebilir ve uyarıları alabilirsiniz.
      </Text>
      <Button href={url} style={buttonStyle}>
        Daveti kabul et
      </Button>
      <Text style={{ ...textStyle, color: colors.muted, fontSize: 14, margin: "16px 0 0" }}>Bağlantı 7 gün geçerlidir.</Text>
    </EmailLayout>
  );
}
