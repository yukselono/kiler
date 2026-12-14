"use client";

/** Masaüstünde "/" ya da Ctrl/⌘+K: genel aramayı açar (yazı alanındayken çalışmaz). */
import { useRouter } from "next/navigation";
import { useEffect } from "react";

function typing(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

export function SearchShortcut() {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      const slash = e.key === "/" && !e.ctrlKey && !e.metaKey && !typing(e.target);
      const cmdK = (e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey) && !e.shiftKey;
      if (!slash && !cmdK) return;
      if (location.pathname === "/ara") return;
      e.preventDefault();
      router.push("/ara");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  return null;
}
