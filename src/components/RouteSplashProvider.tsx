"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SmudgeLoader } from "./SmudgeLoader";

type LoaderPhase = "showing" | "fading" | "hidden";

export function RouteSplashProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [phase, setPhase] = useState<LoaderPhase>("showing");
  const navLockRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const fadeRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (fadeRef.current !== null) {
      window.clearTimeout(fadeRef.current);
      fadeRef.current = null;
    }
  };

  const scheduleHide = (holdMs: number) => {
    clearTimers();
    timerRef.current = window.setTimeout(() => {
      setPhase("fading");
      fadeRef.current = window.setTimeout(() => {
        setPhase("hidden");
        navLockRef.current = false;
      }, 300);
    }, holdMs);
  };

  // Initial entry splash on site open
  useEffect(() => {
    scheduleHide(850);
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ensure loader resolves cleanly after route change settles
  useEffect(() => {
    if (navLockRef.current) {
      scheduleHide(420);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Trigger black jelly loading screen on internal route transitions (e.g. / -> /docs)
  useEffect(() => {
    const onDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as Element | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const hrefAttr = anchor.getAttribute("href");
      if (!hrefAttr || !hrefAttr.startsWith("/") || hrefAttr.startsWith("//")) return;

      const url = new URL(hrefAttr, window.location.origin);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === pathname) return;

      e.preventDefault();
      clearTimers();
      navLockRef.current = true;
      setPhase("showing");

      timerRef.current = window.setTimeout(() => {
        router.push(url.pathname + url.search + url.hash);
      }, 260);
    };

    document.addEventListener("click", onDocumentClick, true);
    return () => document.removeEventListener("click", onDocumentClick, true);
  }, [pathname, router]);

  return (
    <>
      <SmudgeLoader visible={phase !== "hidden"} fading={phase === "fading"} />
      {children}
    </>
  );
}
