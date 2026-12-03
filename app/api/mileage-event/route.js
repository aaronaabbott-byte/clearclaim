import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Records one usage event when a family generates a mileage file (download or
// save). Lets the admin "Mileage logged" card reflect real usage, since a plain
// download otherwise never touches the server. Best-effort — the client fires it
// and ignores the result, so a failure here never blocks the download.
export async function POST(request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });

  const b = await request.json().catch(() => ({}));
  const kind = ["pdf", "jpeg", "save"].includes(b?.kind) ? b.kind : "pdf";
  const miles = Math.max(0, Math.min(1e6, Number(b?.miles) || 0));
  const reimbursement = Math.max(0, Math.min(1e7, Number(b?.reimbursement) || 0));
  const trips = Math.max(0, Math.min(1000, parseInt(b?.trips) || 0));
  const kidId = typeof b?.kidId === "string" && b.kidId ? b.kidId : null;

  const { error } = await supabase.from("mileage_events").insert({
    user_id: user.id, kid_id: kidId, miles, reimbursement, trips, kind, saved: kind === "save",
  });
  if (error) return NextResponse.json({ ok: false }, { status: 200 }); // never block the download
  return NextResponse.json({ ok: true });
}
