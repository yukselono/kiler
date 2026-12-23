/**
 * iOS açılış görselleri: ana ekrandan açılınca sayfa gelene kadar logo görünür. iOS yalnızca ekrana tam uyan görseli
 * kullanır, bu yüzden her ekran boyuna bir dosya gerekir (`pnpm brand:splash`). Android açılışı manifest'teki simge ve
 * zemin renginden kendisi yapar.
 */
export const splashBackground = { light: "#fbf9ff", dark: "#161325" } as const;
export type SplashTheme = keyof typeof splashBackground;

/** Dikey iPhone ekranları: genişlik, yükseklik (pt), piksel oranı. Yeni boy çıkınca satır ekleyip betiği çalıştırın. */
export const splashScreens = [
  [375, 667, 2], // SE 2 ve 3, 8
  [414, 736, 3], // 8 Plus
  [375, 812, 3], // X, XS, 11 Pro, 12 ve 13 mini
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 13, 14, 16e
  [428, 926, 3], // 12 ve 13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 16
  [430, 932, 3], // 14 ve 15 Pro Max, 15 ve 16 Plus
  [402, 874, 3], // 16 Pro, 17, 17 Pro
  [420, 912, 3], // Air
  [440, 956, 3], // 16 ve 17 Pro Max
] as const;

export const splashFile = (w: number, h: number, dpr: number, theme: SplashTheme) => `/splash/${w * dpr}x${h * dpr}${theme === "dark" ? "-koyu" : ""}.png`;

/** `metadata.appleWebApp.startupImage` */
export const startupImages = splashScreens.flatMap(([w, h, dpr]) =>
  (["light", "dark"] as const).map((theme) => ({
    url: splashFile(w, h, dpr, theme),
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait) and (prefers-color-scheme: ${theme})`,
  })),
);
