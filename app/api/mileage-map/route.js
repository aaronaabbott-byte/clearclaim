import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

// Generates a route-map image for a trip so families don't have to screenshot
// Google Maps themselves. Step 1: Routes API (computeRoutes) for the driving
// distance + the encoded route polyline. Step 2: Static Maps API renders that
// polyline with Start/End markers. Returns the image as a data URL plus one-way
// miles; the client uploads the image as the trip's map proof.
//
// Needs GOOGLE_MAPS_API_KEY with BOTH the Routes API and the Maps Static API
// enabled on the project (the key's "Maps Platform" bundle already allows them).
export async function POST(request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return NextResponse.json({ error: "Map lookup isn't set up on this server yet." }, { status: 503 });

  const b = await request.json().catch(() => ({}));
  const start = String(b?.start || "").trim().slice(0, 300);
  const end = String(b?.end || "").trim().slice(0, 300);
  if (!start || !end) return NextResponse.json({ error: "Enter both a start and end address first." }, { status: 400 });

  try {
    // 1) Route: distance + polyline.
    const rr = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.polyline.encodedPolyline",
      },
      body: JSON.stringify({ origin: { address: start }, destination: { address: end }, travelMode: "DRIVE", units: "IMPERIAL" }),
    });
    const rj = await rr.json().catch(() => ({}));
    if (!rr.ok) {
      const detail = rj?.error?.message ? ` (${rj.error.message})` : "";
      return NextResponse.json({ error: `Google rejected the route: ${rj?.error?.status || rr.status}${detail}` }, { status: 502 });
    }
    const route = rj?.routes?.[0];
    const poly = route?.polyline?.encodedPolyline;
    if (!route || route.distanceMeters == null) {
      return NextResponse.json({ error: "Couldn't find a driving route between those addresses." }, { status: 422 });
    }
    const miles = Math.round((route.distanceMeters / 1609.344) * 10) / 10;

    // 2) Static map with the route drawn + endpoint markers.
    const params = new URLSearchParams();
    params.set("size", "640x420");
    params.set("scale", "2");
    params.set("format", "png");
    params.set("maptype", "roadmap");
    params.append("markers", `color:0x16324e|label:A|${start}`);
    params.append("markers", `color:0x9a2b25|label:B|${end}`);
    if (poly) params.set("path", `weight:4|color:0x1f6febff|enc:${poly}`);
    params.set("key", key);
    const mapRes = await fetch(`https://maps.googleapis.com/maps/api/staticmap?${params.toString()}`);
    if (!mapRes.ok) {
      const txt = await mapRes.text().catch(() => "");
      return NextResponse.json({ error: `Map image failed: ${mapRes.status}${txt ? ` (${txt.slice(0, 120)})` : ""}`, miles }, { status: 502 });
    }
    const buf = Buffer.from(await mapRes.arrayBuffer());
    if (buf.length < 200) return NextResponse.json({ error: "Map image came back empty.", miles }, { status: 502 });
    const dataUrl = `data:image/png;base64,${buf.toString("base64")}`;
    return NextResponse.json({ dataUrl, miles });
  } catch (e) {
    await logError("api/mileage-map", e);
    return NextResponse.json({ error: "Map lookup failed — upload a screenshot instead." }, { status: 500 });
  }
}
