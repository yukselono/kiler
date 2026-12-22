import type { ReactNode } from "react";

/**
 * Ayarlar ve alt sayfaları geniş ekranda bütün genişliği kullanır (`data-wide`).
 * `data-settings`: ortak form parçaları (components/app/form.tsx, household-editors.tsx) burada kart içi görünüme geçer;
 * kurulum sihirbazı ve plan düzenleyicisi etkilenmez.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div data-wide data-settings>
      {children}
    </div>
  );
}
