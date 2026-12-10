"use client";

import { Analytics } from "@vercel/analytics/next";
import { redactAnalyticsUrl } from "@/lib/analytics";

/** Vercel Web Analytics: yalnızca üretim dağıtımında yüklenir (bkz. app/layout.tsx); adresler ayıklanarak gönderilir. */
export function SiteAnalytics() {
  return (
    <Analytics
      mode="production"
      beforeSend={(event) => {
        const url = redactAnalyticsUrl(event.url);
        return url ? { ...event, url } : null;
      }}
    />
  );
}
