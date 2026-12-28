import { Text } from "react-email";
import { CodeBox, colors, EmailLayout, headingStyle, textStyle } from "./layout";

/** Hesap silme onay kodu (Ayarlar → Hesap ve gizlilik → Hesabımı sil). */
export function AccountDeletionEmail({ code }: { code: string }) {
  return (
    <EmailLayout preview={`Hesap silme kodunuz: ${code}`}>
      <Text style={headingStyle}>Hesap silme kodunuz</Text>
      <Text style={textStyle}>
        Kiler hesabınızı kalıcı olarak silmek için bu kodu uygulamadaki onay penceresine yazın. Kod 10 dakika geçerlidir.
      </Text>
      <CodeBox code={code} />
      <Text style={{ ...textStyle, color: colors.danger }}>
        Hesap silinince tek üyesi olduğunuz haneler tüm verisiyle silinir ve bu işlem geri alınamaz.
      </Text>
      <Text style={{ ...textStyle, color: colors.muted, fontSize: 14 }}>
        Bu isteği siz yapmadıysanız kodu kimseyle paylaşmayın ve bu e-postayı görmezden gelin; hesabınız silinmez.
      </Text>
    </EmailLayout>
  );
}
