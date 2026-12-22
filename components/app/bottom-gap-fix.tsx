"use client";

import { useEffect } from "react";
import { bottomGap } from "@/lib/bottom-gap";

/** Klavyenin kapanma hareketi bitmeden ölçülmez. */
const SETTLE_MS = 450;

function isEditing() {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement) return !["button", "checkbox", "file", "radio", "range", "reset", "submit"].includes(el.type);
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);
}

/** Tam yükseklik oturum boyunca saklanır: pencere takılıyken açılan yeni sayfa (Kesinti) da doğru değeri bilir. */
function fullHeight() {
  const key = `kiler:tam-yukseklik:${window.innerWidth}`;
  let known = 0;
  try {
    known = Number(sessionStorage.getItem(key)) || 0;
    if (window.innerHeight > known) sessionStorage.setItem(key, String(window.innerHeight));
  } catch {
    // Depolama kapalıysa yalnızca o anki değer kullanılır.
  }
  return Math.max(known, window.innerHeight);
}

/**
 * Yalnızca iOS'ta ana ekrandan açılan uygulamada çalışır (`navigator.standalone`); tarayıcı sekmesinde adres çubuğu
 * yüksekliği zaten değiştirdiği için dokunmaz. Boşluğu `--alt-kenar` ile alta sabitlenen bütün çubuklara verir.
 */
export function BottomGapFix() {
  useEffect(() => {
    if ((navigator as Navigator & { standalone?: boolean }).standalone !== true) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let applied = 0;

    const measure = () => {
      const gap = bottomGap({
        fullHeight: fullHeight(),
        innerHeight: window.innerHeight,
        visualHeight: vv.height,
        offsetTop: vv.offsetTop,
        scale: vv.scale,
        editing: isEditing(),
      });
      if (gap === applied) return;
      applied = gap;
      if (gap) root.style.setProperty("--alt-kenar", `${-gap}px`);
      else root.style.removeProperty("--alt-kenar");
    };
    const settle = () => {
      // Düzeltme uygulanmışsa pencere düzelir düzelmez geri alınır; yeni düzeltme için hareketin bitmesi beklenir.
      if (applied) measure();
      clearTimeout(timer);
      timer = setTimeout(measure, SETTLE_MS);
    };

    // Klavye hemen açılabilir: tam yükseklik beklemeden kaydedilir.
    fullHeight();
    settle();
    const targets: [EventTarget, string][] = [
      [vv, "resize"],
      [vv, "scroll"],
      [window, "resize"],
      [window, "scroll"],
      [window, "pageshow"],
      [document, "focusin"],
      [document, "focusout"],
      [document, "visibilitychange"],
    ];
    for (const [t, e] of targets) t.addEventListener(e, settle, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const [t, e] of targets) t.removeEventListener(e, settle);
      root.style.removeProperty("--alt-kenar");
    };
  }, []);
  return null;
}
