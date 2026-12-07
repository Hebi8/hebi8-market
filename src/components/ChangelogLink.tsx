"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { APP_INFO } from "@/lib/app-info";
import { CHANGELOG_SEEN, newerMinor } from "@/lib/changelog";
import { useLocalStorage } from "@/lib/use-local-storage";
import { useLocale } from "./UiProvider";

function stored(): boolean {
  try {
    return window.localStorage.getItem(CHANGELOG_SEEN) !== null;
  } catch {
    return true;
  }
}

/**
 * Updates link in the header, with a subtle dot while this browser has not seen a newer minor
 * release's notes. A first visit just remembers the version; opening the changelog marks it seen.
 */
export function ChangelogLink({ className = "" }: { className?: string }) {
  const locale = useLocale();
  const pathname = usePathname();
  const [seen, setSeen] = useLocalStorage<string | null>(CHANGELOG_SEEN, null);
  // read storage itself: on the first commit the hook still has the server's fallback
  useEffect(() => {
    if (pathname === "/changelog" || !stored()) setSeen(APP_INFO.version);
  }, [pathname, setSeen]);
  const fresh = seen !== null && newerMinor(APP_INFO.version, seen);
  const label = locale === "en" ? "Updates" : "更新";
  return (
    <Link
      href="/changelog"
      className={`relative flex h-[26px] shrink-0 items-center justify-center rounded text-muted hover:text-fg max-sm:w-5 ${className}`}
      aria-label={fresh ? (locale === "en" ? `${label} (new release v${APP_INFO.version})` : `${label}（有新版本 v${APP_INFO.version}）`) : label}
      title={fresh ? (locale === "en" ? `New release v${APP_INFO.version}` : `有新版本 v${APP_INFO.version}`) : label}
    >
      <span className="hidden sm:inline">{label}</span>
      <svg className="sm:hidden" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 2.5v2M8 11.5v2M2.5 8h2M11.5 8h2M4.1 4.1l1.4 1.4M10.5 10.5l1.4 1.4M11.9 4.1l-1.4 1.4M5.5 10.5l-1.4 1.4" />
      </svg>
      {fresh && <span aria-hidden className="absolute top-0.5 right-0 size-1.5 rounded-full bg-accent sm:-top-0.5 sm:-right-1.5" />}
    </Link>
  );
}
