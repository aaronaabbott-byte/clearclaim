import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { photoshopStyleJpeg } from "@/lib/jpeg-like-photoshop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Takes the mileage summary the browser drew (PNG, base64) and returns it as a
// grayscale, progressive, 72 ppi JPEG between 2 and 4 MB (ClassWallet needs
// 2-10 MB). Returned as raw image/jpeg bytes, not base64 JSON, to stay well
// under Vercel's 4.5 MB response limit. See lib/jpeg-like-photoshop.js.
export async function POST(request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const b = await request.json().catch(() => ({}));
  const raw = String(b?.png || "").replace(/^data:image\/\w+;base64,/, "");
  if (raw.length < 100) return NextResponse.json({ error: "No image received." }, { status: 400 });
  if (raw.length > 8_000_000) return NextResponse.json({ error: "Image too large." }, { status: 413 });
  try {
    const jpg = await photoshopStyleJpeg(Buffer.from(raw, "base64"));
    return new Response(jpg, { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
  } catch (e) {
    await logError("api/summary-image", e);
    return NextResponse.json({ error: "Couldn't build the summary image." }, { status: 500 });
  }
}
