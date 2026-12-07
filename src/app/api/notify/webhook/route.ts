import { NextResponse, type NextRequest } from "next/server";
import { localeFromRequest } from "@/lib/i18n";
import { channelSummary, httpUrl, setUserChannel } from "@/lib/notify";
import { requirePublicUrl } from "@/lib/public-address";
import { notifyCaller } from "@/lib/notify-caller";

export const dynamic = "force-dynamic";

/** Save the viewer's webhook: `{ url, format: "text" | "json" }`. */
export async function PUT(request: NextRequest) {
  const caller = notifyCaller(request);
  if (caller instanceof NextResponse) return caller;
  const locale = localeFromRequest(request);
  const en = locale === "en";
  const body = (await request.json().catch(() => null)) as { url?: unknown; format?: unknown } | null;
  const format = body?.format ?? "text";
  const where = en ? "Webhook URL" : "webhook 地址";
  let url: string;
  try {
    if (typeof body?.url !== "string" || !body.url.trim()) throw new Error(en ? "Enter a webhook URL" : "请填写 webhook 地址");
    if (format !== "text" && format !== "json") throw new Error(en ? "Format must be text or json" : "格式应为 text 或 json");
    url = httpUrl(body.url.trim(), where, locale);
    if (caller.vault) await requirePublicUrl(url, where, locale);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
  setUserChannel(caller.login, "webhook", { url, format });
  return NextResponse.json(channelSummary(caller.vault, caller.owner));
}

export async function DELETE(request: NextRequest) {
  const caller = notifyCaller(request);
  if (caller instanceof NextResponse) return caller;
  setUserChannel(caller.login, "webhook", null);
  return NextResponse.json(channelSummary(caller.vault, caller.owner));
}
