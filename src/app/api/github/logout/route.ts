import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, crossSite } from "@/lib/github";
import { localeFromRequest } from "@/lib/i18n";
import { deleteSession } from "@/lib/secrets";

export const dynamic = "force-dynamic";

/** Sign out: forget the session here (the GitHub authorization itself stays). */
export async function POST(request: NextRequest) {
  if (crossSite(request.headers)) return NextResponse.json({ error: localeFromRequest(request) === "en" ? "Cross-site request rejected" : "跨站请求被拒绝" }, { status: 403 });
  deleteSession(request.cookies.get(SESSION_COOKIE)?.value);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
