import { NextResponse, type NextRequest } from "next/server";
import { localeFromRequest } from "@/lib/i18n";
import { channelNames, channelsFor, deliver, testDigest } from "@/lib/notify";
import { notifyCaller } from "@/lib/notify-caller";

export const dynamic = "force-dynamic";

/** Send test message to every channel the viewer's alerts would go to. */
export async function POST(request: NextRequest) {
  const caller = notifyCaller(request);
  if (caller instanceof NextResponse) return caller;
  const locale = localeFromRequest(request);
  const { config } = channelsFor(caller.vault, caller.owner);
  if (channelNames(config).length === 0) {
    return NextResponse.json({ error: locale === "en" ? "No notification channels configured yet" : "还没有可用的通知通道" }, { status: 409 });
  }
  const { title, text } = testDigest(config.link);
  return NextResponse.json(await deliver(config, title, text, [], locale));
}
