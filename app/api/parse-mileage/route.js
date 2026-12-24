import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { planFrom } from "@/lib/plan";
import { parseMileageWorkbook, parseMileageCsv, sheetKind } from "@/lib/mileage-sheet";
import { extractPdfTextItems } from "@/lib/pdf-text";
import {
  mileageFileKind, tripsFromPdfItems, parseMileageModelJson,
  PDF_BASE64_LIMIT, PDF_PAGE_LIMIT, PDF_READ_ERROR, PDF_TOO_BIG, PDF_TOO_LONG,
} from "@/lib/mileage-pdf-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Parses a mileage log the family already filled out — the state's Travel
// Reimbursement Request Form as .xlsx, or a PDF saved from Google Sheets / Excel —
// so ClearClaim can read the trips back in and re-render them as an upload
// ClassWallet will accept.
//
// Spreadsheets stay on the local reader (no plan check). PDFs are read from
// their text first. A scanned PDF, which has no text, is sent to the document
// model only for a Family plan, the same gate as receipt scanning.

const SHEET_EMPTY = "Couldn't find any trips in that sheet. It needs a row of headings (date, starting location, ending location, mileage) with the trips listed under them.";
const SHEET_BAD = "Couldn't read that file. Save it as an Excel file (.xlsx) or a .csv and try that.";
const SHEET_OLD = "That's the older Excel format (.xls). Open it, choose Save As, pick Excel Workbook (.xlsx), and import that.";

async function readPdfWithModel(buf) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const model = process.env.ANTHROPIC_MODEL || "claude-haiku-4-5-20251001";
  const system = `You read a PDF of a parent's mileage log, usually a Google Sheets or Excel export of a travel reimbursement form. Extract ONLY what is printed. Return ONLY minified JSON with keys studentName (string), date (the form's current date as YYYY-MM-DD, or ""), and trips (array). Each trip has date (YYYY-MM-DD or ""), startName, startAddr, endName, endAddr, roundTrip (true only if that row says yes), and miles (number printed, do not double a round trip). Do not invent rows. If you cannot see a trip table, return {"studentName":"","date":"","trips":[]}. No markdown.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model, max_tokens: 4000, system,
      messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } },
        { type: "text", text: "Extract the mileage trips as JSON." },
      ] }],
    }),
  });
  if (!r.ok) return null;
  const j = await r.json();
  const text = (j?.content || []).map(c => c?.text || "").join("\n");
  return parseMileageModelJson(text);
}

async function handlePdf(buf, supabase, userId) {
  if (buf.length > Math.floor(PDF_BASE64_LIMIT * 3 / 4)) {
    return NextResponse.json({ error: PDF_TOO_BIG }, { status: 413 });
  }

  let extracted = null;
  try {
    extracted = await extractPdfTextItems(buf, { maxPages: PDF_PAGE_LIMIT });
    const parsed = tripsFromPdfItems(extracted.items);
    if (parsed.trips.length) return NextResponse.json(parsed);
  } catch (e) {
    await logError("api/parse-mileage", e);
  }

  if (extracted && extracted.numPages > PDF_PAGE_LIMIT) {
    return NextResponse.json({ error: PDF_TOO_LONG }, { status: 422 });
  }

  // Text wasn't a readable table. The document model is the Family-plan fallback
  // (same check receipt scanning uses). Otherwise tell them to use Excel.
  const { data: ent } = await supabase.from("entitlements").select("*").eq("user_id", userId).single();
  const key = process.env.ANTHROPIC_API_KEY;
  if (planFrom(ent).family && key) {
    try {
      const ai = await readPdfWithModel(buf);
      if (ai?.trips?.length) return NextResponse.json(ai);
    } catch (e) {
      await logError("api/parse-mileage", e);
    }
  }
  return NextResponse.json({ error: PDF_READ_ERROR }, { status: 422 });
}

export async function POST(request) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const b64 = String(body?.fileBase64 || "");
  if (b64.length < 50) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (b64.length > 9_000_000) return NextResponse.json({ error: "That file is too large." }, { status: 413 });

  const buf = Buffer.from(b64, "base64");
  if (mileageFileKind(buf) === "pdf") return handlePdf(buf, supabase, user.id);

  try {
    const kind = sheetKind(buf);
    if (kind === "xls") return NextResponse.json({ error: SHEET_OLD }, { status: 422 });
    const parsed = kind === "csv" ? parseMileageCsv(buf) : parseMileageWorkbook(buf);
    // Log the miss (never the contents) so failed imports show up in admin.
    if (!parsed.trips.length) await logError("api/parse-mileage", `no trips found (${kind})`, { severity: "warn" });
    if (!parsed.trips.length) return NextResponse.json({ error: SHEET_EMPTY }, { status: 422 });
    return NextResponse.json(parsed);
  } catch (e) {
    await logError("api/parse-mileage", e);
    return NextResponse.json({ error: SHEET_BAD }, { status: 500 });
  }
}
