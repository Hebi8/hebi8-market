/** Server-side request locale resolution via Next.js async cookies() and headers(). */
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, parseLocale, resolveLocale, type Locale } from "./i18n";

export async function getLocale(): Promise<Locale> {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const fromCookie = parseLocale(cookieValue);
  if (fromCookie) return fromCookie;
  let acceptLanguage: string | null = null;
  try {
    acceptLanguage = (await headers()).get("accept-language");
  } catch {
    // tests mocking next/headers with only cookies() leave headers() undefined
  }
  return resolveLocale(cookieValue, acceptLanguage);
}
