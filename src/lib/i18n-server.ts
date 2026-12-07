/** Server-side request locale resolution via Next.js async cookies() and headers(). */
import * as nextHeaders from "next/headers";
import { LOCALE_COOKIE, parseLocale, resolveLocale, type Locale } from "./i18n";

export async function getLocale(): Promise<Locale> {
  const cookieValue = (await nextHeaders.cookies()).get(LOCALE_COOKIE)?.value;
  const fromCookie = parseLocale(cookieValue);
  if (fromCookie) return fromCookie;
  let acceptLanguage: string | null = null;
  try {
    acceptLanguage = (await nextHeaders.headers()).get("accept-language");
  } catch {
    // tests mocking next/headers with only cookies() omit headers()
  }
  return resolveLocale(cookieValue, acceptLanguage);
}
