import { Text } from "react-email";
import { EmailLayout, headingStyle, textStyle } from "./layout";

/** Yöneticiye günlük iş uyarısı: yalnızca sayılar ve hane kimlikleri (kişisel veri yok). */
export function CronAlertEmail({ slot, lines, householdIds }: { slot: string; lines: string[]; householdIds: string[] }) {
  return (
    <EmailLayout preview={`Günlük iş sorunlu tamamlandı (${slot})`}>
      <Text style={headingStyle}>Günlük iş sorunlu tamamlandı</Text>
      <Text style={textStyle}>Dilim: {slot}</Text>
      {lines.map((line) => (
        <Text key={line} style={{ ...textStyle, margin: "0 0 4px" }}>
          {line}
        </Text>
      ))}
      {householdIds.length ? (
        <Text style={{ ...textStyle, marginTop: 12, fontFamily: "monospace", fontSize: 13 }}>
          Hane kimlikleri: {householdIds.join(", ")}
        </Text>
      ) : null}
      <Text style={{ ...textStyle, fontSize: 13 }}>Ayrıntılar için Vercel günlüklerinde “[cron]” satırlarına bakın.</Text>
    </EmailLayout>
  );
}
