// Domain logic shared by the app — ported from the ClearClaim prototype.
export const SETTINGS = [
  { value: "homeschool", label: "Homeschool" },
  { value: "school", label: "Private school" },
];

export const PATHWAYS = [
  { value: "reimbursement", short: "Reimbursement", label: "Reimbursement — you paid out of pocket", desc: "You paid out of pocket." },
  { value: "directpay", short: "Direct Pay", label: "Direct Pay — the vendor is billed directly", desc: "The vendor is billed directly." },
  { value: "marketplace", short: "Marketplace", label: "Marketplace — ordered through the ClassWallet marketplace", desc: "Ordered through the ClassWallet marketplace." },
];
// Fields each pathway actually needs — drives the form so parents only see what applies.
export const PATHWAY_FIELDS = {
  reimbursement: { receipt: true, payment: true, date: true },
  directpay:     { receipt: false, payment: false, date: false, invoiceOptional: true },
  marketplace:   { receipt: false, payment: false, date: true, invoiceOptional: true, marketplace: true },
};

// The official ClassWallet reimbursement categories (purses). Pick the ONE that
// fits at submission. Musical instruments and furniture live under Educational
// Supplies now. Source: ClassWallet Categories sheet.
export const CATEGORIES = [
  "Curriculum",
  "Tuition and Fees",
  "Tutoring",
  "Instructional Services – Core or Co-Curricular",
  "Testing Costs",
  "Therapy Fees",
  "Educational Supplies",
  "Technology (computers, tablets, printers, and all tech-related accessories)",
  "Extra-Curricular, Physical Education, and Field Trips",
  "Transportation",
  "School Uniforms",
];

// Program funding reference (Arkansas EFA, 2026-27). NET amounts after fees.
export const FUNDING = {
  year: "2026-27",
  nonSucceed: { annual: 7208, quarterly: 1802 },
  succeed:    { annual: 8011, quarterly: 2002.75 },
  quarterlyDates: ["Aug 20", "Oct 29", "Feb 4", "Apr 8"],
  extracurricularCapPct: 0.25,   // travel, PE, field trips, extracurriculars
  travelCapPct: 0.25,
  techCapPerStudent: 1000,
  mileageRate: 0.52,
  deskMax: 300, chairMax: 150,   // one of each per student; no gaming chair
};
// 25% cap in dollars for a standard (non-Succeed) student this year.
const CAP_25 = Math.round(FUNDING.nonSucceed.annual * 0.25); // ~$1,802

// The Arkansas EFA budget year runs Jul 1 – Jun 30.
export function efaBudgetYear(dateStr) {
  const d = dateStr ? new Date(dateStr.length <= 10 ? dateStr + "T00:00:00" : dateStr) : new Date();
  const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; // month 6 = July
  return {
    startYear: y,
    label: `${y}–${String((y + 1) % 100).padStart(2, "0")}`,
    start: `${y}-07-01`,
    end: `${y + 1}-06-30`,
  };
}
export function claimDate(c) { return c.date || (c.created_at ? String(c.created_at).slice(0, 10) : null); }
export function inBudgetYear(c, by) { const d = claimDate(c); return !!d && d >= by.start && d <= by.end; }

// Funding tiers a student can be on. The 25% caps scale with annual funding.
export const FUNDING_TIERS = [
  { value: "standard", label: "Standard ($7,208/yr)" },
  { value: "succeed", label: "Succeed ($8,011/yr)" },
];
export function annualFunding(tier) {
  return tier === "succeed" ? FUNDING.succeed.annual : FUNDING.nonSucceed.annual;
}
export function annualCaps(tier) {
  const cap25 = Math.round(annualFunding(tier) * 0.25);
  return { technology: FUNDING.techCapPerStudent, extracurricular: cap25, travel: cap25 };
}

// Caps that accumulate per student, per budget year. `tier` scales the 25% caps.
// Returns null for uncapped categories.
export function categoryCap(category, tier) {
  const c = (category || "").toLowerCase();
  const caps = annualCaps(tier);
  if (c.includes("technology"))
    return { key: "technology", label: "Technology", amount: caps.technology };
  if (c.includes("extra-curricular") || c.includes("field trip") || c.includes(" pe"))
    return { key: "extracurricular", label: "Extracurricular / PE / field trips", amount: caps.extracurricular };
  if (c.includes("travel") || c.includes("mileage") || c.includes("transportation"))
    return { key: "travel", label: "Travel / mileage", amount: caps.travel };
  return null;
}
// What a single claim contributes to its category cap. ADE counts the tech cap
// on the base price (pre-tax, pre-shipping), so prefer base_price when set;
// otherwise fall back to the full amount.
export function capContribution(c) {
  const base = c.base_price;
  const useBase = base !== null && base !== undefined && base !== "" && Number(base) > 0;
  return (useBase ? Number(base) : Number(c.amount)) || 0;
}

// Sum a student's prior claims that fall under the same cap in the same budget year.
export function priorCapSpend(claims, kidId, capKey, by, excludeId) {
  return (claims || [])
    .filter(c => c.kid_id === kidId && c.id !== excludeId
      && (categoryCap(c.category) || {}).key === capKey && inBudgetYear(c, by))
    .reduce((s, c) => s + capContribution(c), 0);
}

// Sum manually-logged cap entries (marketplace / already-approved spend that
// never became a claim) under the same cap in the same budget year. Entries use
// `entry_date`; fall back to `date` / created_at like claims do.
export function sumCapEntries(entries, kidId, capKey, by) {
  return (entries || [])
    .filter(e => e.kid_id === kidId && (categoryCap(e.category) || {}).key === capKey
      && inBudgetYear({ date: e.entry_date || e.date, created_at: e.created_at }, by))
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);
}

// ---------------------------------------------------------------------------
// EFA Program Price Guidance (official sheet, updated 2026-08-20). Recommended
// amounts — not hard caps or guarantees. `max` is the higher listed tier.
// eligible:false items are listed "Not Eligible". `inst` = musical instrument
// (proof of enrollment required). `dated` items follow the Aug-18 grandfather.
// ---------------------------------------------------------------------------
export const PG_UPDATED = "2026-08-20";
const NONQUAL_DATE = "2026-08-18";
const PG = [
  // Musical instruments (Beginner / Advanced → max = Advanced). Proof of enrollment required.
  { kw: ["acoustic guitar"], max: 500, inst: 1 }, { kw: ["electric guitar"], max: 800, inst: 1 },
  { kw: ["box drum", "cajon"], max: 400, inst: 1 }, { kw: ["cello"], max: 1200, inst: 1 },
  { kw: ["clarinet"], max: 900, inst: 1 }, { kw: ["drum set", "drum kit"], max: 800, inst: 1 },
  { kw: ["euphonium", "baritone horn"], max: 1000, inst: 1 }, { kw: ["flute"], max: 900, inst: 1 },
  { kw: ["french horn"], max: 1000, inst: 1 }, { kw: ["mandolin", "banjo"], max: 500, inst: 1 },
  { kw: ["oboe"], max: 1000, inst: 1 }, { kw: ["piano", "keyboard (piano)", "digital piano"], max: 900, inst: 1 },
  { kw: ["recorder"], max: 100, inst: 1 }, { kw: ["saxophone"], max: 900, inst: 1 },
  { kw: ["trombone"], max: 900, inst: 1 }, { kw: ["trumpet", "cornet"], max: 900, inst: 1 },
  { kw: ["tuba"], max: 1200, inst: 1 }, { kw: ["ukulele"], max: 300, inst: 1 },
  { kw: ["violin", "viola"], max: 700, inst: 1 },
  // Scientific instruments
  { kw: ["binoculars"], max: 100 }, { kw: ["smartphone microscope", "camera microscope"], max: 50 },
  { kw: ["chemistry lab kit", "chemistry kit"], max: 300 }, { kw: ["dissection kit"], max: 100 },
  { kw: ["incubator"], max: 200 }, { kw: ["grow light", "growing system", "grow tray"], max: 150 },
  { kw: ["insect collection", "insect life cycle"], max: 100 }, { kw: ["loupe", "magnifying glass"], max: 25 },
  { kw: ["microscope"], max: 350 }, { kw: ["raised garden bed", "raised bed"], max: 100 },
  { kw: ["rock kit", "mineral kit", "rock/mineral"], max: 150 }, { kw: ["telescope"], max: 300 },
  { kw: ["seeds", "soil amendment", "plants"], max: 100 },
  { kw: ["gardening hand tool", "garden hand tool", "garden trowel", "hand trowel"], max: null, eligible: false }, // banned — not on the approved list (corrected)
  // Furniture
  { kw: ["desk"], max: 300 }, { kw: ["chair"], max: 150 },
  { kw: ["bookshelf", "bookcase"], max: null, eligible: false },
  { kw: ["dining table"], max: null, eligible: false },
  { kw: ["storage container", "storage cabinet", "filing cabinet"], max: null, eligible: false },
  { kw: ["gaming chair"], max: null, eligible: false },
  // Technology (also under the $1,000 tech cap)
  { kw: ["3d printer"], max: 300 }, { kw: ["computer speaker"], max: 50 },
  { kw: ["headphone", "earbud"], max: 100 }, { kw: ["keyboard"], max: 75 },
  { kw: ["microphone"], max: 50 }, { kw: ["modem", "router"], max: 200 },
  { kw: ["monitor"], max: 150 }, { kw: ["mouse"], max: 50 },
  { kw: ["printer", "scanner"], max: 500 }, { kw: ["projector"], max: 200 },
  { kw: ["webcam"], max: 25 }, { kw: ["wi-fi extender", "wifi extender"], max: 100 },
  { kw: ["digital calendar"], max: null, eligible: false },
  { kw: ["protective case", "device case", "phone case", "tablet case"], max: null, eligible: false },
  { kw: ["bluetooth speaker"], max: null, eligible: false },
  // General school supplies
  { kw: ["accounting calculator"], max: 75 }, { kw: ["graphing calculator"], max: 150 },
  { kw: ["scientific calculator"], max: 50 }, { kw: ["basic calculator"], max: 15 },
  { kw: ["dry erase board", "whiteboard", "chalkboard"], max: 150 }, { kw: ["globe"], max: 100 },
  { kw: ["label maker"], max: 50 }, { kw: ["laminating sheet", "laminating pouch"], max: 50 },
  { kw: ["laminator"], max: 75 }, { kw: ["paper cutter"], max: 50 },
  { kw: ["planner"], max: 30 }, { kw: ["binding machine"], max: 100 },
  { kw: ["wall calendar", "desk calendar"], max: 30 }, { kw: ["clock"], max: 30 },
  // CTE
  { kw: ["chomp saw"], max: 250 }, { kw: ["chicken coop"], max: 300 },
  { kw: ["greenhouse"], max: 400 }, { kw: ["sewing machine"], max: 300 },
  { kw: ["vinyl cutter", "cricut", "silhouette"], max: 200 }, { kw: ["wood shop", "woodshop"], max: 400 },
  // Uniforms
  { kw: ["uniform dress", "jumper", "skort"], max: 45 }, { kw: ["uniform pant"], max: 45 },
  { kw: ["uniform short"], max: 40 }, { kw: ["uniform shirt", "polo", "cardigan"], max: 35 },
  // Physical education / other explicitly ineligible
  { kw: ["sports equipment", "athletic gear", "weightlifting", "helmet", "sports ball", "bat "], max: null, eligible: false },
  { kw: ["sports uniform"], max: null, eligible: false },
  { kw: ["footwear", "shoes", "sneaker"], max: null, eligible: false },
  { kw: ["jeans"], max: null, eligible: false },
  { kw: ["spirit wear"], max: null, eligible: false },
  { kw: ["outerwear", "jacket", "coat"], max: null, eligible: false },
  { kw: ["underwear", "socks", "hosiery", "undergarment"], max: null, eligible: false },
  { kw: ["jewelry", "hair accessor", "purse", "watch"], max: null, eligible: false },
  // Dated (grandfathered before Aug 18)
  { kw: ["backpack", "briefcase", "laptop bag"], max: null, eligible: false, dated: 1 },
  { kw: ["lunchbox", "lunch box"], max: null, eligible: false, dated: 1 },
  // Newly listed eligible items — updated ClassWallet Categories sheet. No price
  // guidance figure on the categories sheet, so no cap note; ok:1 confirms eligible.
  { kw: ["tonie box", "toniebox", "tonies", "tonie"], ok: 1 },
  { kw: ["yoto"], ok: 1 },
  { kw: ["3d printer filament", "3d filament", "printer filament", "filament"], ok: 1 },
  { kw: ["printer ink", "ink cartridge", "printer toner", "toner cartridge"], ok: 1 },
  { kw: ["printer paper"], ok: 1 },
  { kw: ["digital camera", "camera with accessories"], ok: 1 },
  { kw: ["culinary class", "culinary supplies"], ok: 1 },
  { kw: ["auto shop", "automotive shop"], ok: 1 },
  { kw: ["supplemental reading", "supplementary reading"], ok: 1 },
  { kw: ["art supplies", "art supply"], ok: 1 },
  { kw: ["sewing fabric", "sewing notions", "fabric and notions"], ok: 1 },
  // Added from the updated ClassWallet Categories sheet (rev. 2). Additive only.
  { kw: ["box kit", "science box kit", "activity box kit"], ok: 1 },
  // General PE equipment is eligible; competitive/athletic gear above stays ineligible.
  // Scoped to unambiguous PE terms so recreational "scooters"/"cones" aren't auto-marked eligible.
  { kw: ["hula hoop"], ok: 1 }, { kw: ["jump rope"], ok: 1 },
  { kw: ["playground ball"], ok: 1 }, { kw: ["agility cone"], ok: 1 },
  { kw: ["pe equipment", "physical education equipment"], ok: 1 },
];
// ---------------------------------------------------------------------------
// Split reimbursements. One-per-family capped items (a gym membership, a house-
// hold printer, a co-op fee, a garden bed) must be split across the funded
// students and each child's submission has to show the math. These helpers keep
// the arithmetic exact (work in cents) and produce the reviewer-facing note.
// ---------------------------------------------------------------------------
export function splitEqualCents(totalCents, n) {
  if (n <= 0) return [];
  const base = Math.floor(totalCents / n);
  const rem = totalCents - base * n;           // distribute the leftover pennies
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

// shares: [{ name, amount }] in dollars. Returns the reviewer breakdown string.
export function buildSplitNote(total, shares, method = "equal") {
  const money = (n) => `$${Number(n).toFixed(2)}`;
  const how = method === "equal"
    ? `Split equally across ${shares.length} funded students`
    : `Split across ${shares.length} funded students`;
  const lines = shares.map(s => `${s.name}: ${money(s.amount)}`).join("; ");
  return `${how}. Total ${money(total)} = ${lines}. This student's portion is claimed here; the same receipt and proof of payment are attached to each student's submission.`;
}

const INSTRUMENT_CATS = ["instrument"];

export function checkClaim(c) {
  const out = []; const push = (level, msg) => out.push({ level, msg });
  const pw = c.pathway || "reimbursement";
  if (pw === "marketplace") {
    push("ok","Marketplace order — ClassWallet now asks for order details on marketplace purchases. Keep the order confirmation and an itemized description. No out-of-pocket receipt or proof of payment needed.");
    c.vendor ? push("ok","Marketplace vendor entered.") : push("warn","Add the marketplace vendor (e.g. Best Buy).");
    c.items ? push("ok","Item description entered.") : push("warn","Describe the item(s) ordered.");
  } else if (pw === "directpay") {
    push("ok","Direct Pay — submit as a payment request to the vendor. No out-of-pocket payment, receipt, or proof of payment needed.");
    c.vendor ? push("ok","Vendor entered.") : push("fail","Choose the Direct Pay vendor.");
  } else if (c.mileage_log) {
    push("ok","Mileage log saved with this claim. It takes the place of a receipt and proof of payment.");
    c.date ? push("ok","Date entered.") : push("fail","No date entered.");
  } else {
    c.receipt_count ? push("ok","Receipt attached.") : push("fail","No receipt attached.");
    c.payment_count ? push("ok","Proof of payment attached.") : push("warn","No proof-of-payment screenshot — strongly recommended (required in practice for PayPal charges).");
    c.date ? push("ok","Date entered.") : push("fail","No date — the receipt must show an actual date.");
    c.vendor ? push("ok","Store/vendor entered.") : push("warn","No store name — the receipt must clearly show the store.");
  }
  (+c.amount > 0) ? push("ok","Amount entered.") : push("fail","No amount entered.");
  c.category ? push("ok","Category selected.") : push("fail","Pick one expense category.");
  (c.purpose || c.reasoning) ? push("ok","Educational reasoning provided.") : push("warn","Add a short note on how the student uses these items.");
  const hay = ((c.items||"")+" "+(c.purpose||"")+" "+(c.vendor||"")).toLowerCase();
  const cat = (c.category || "").toLowerCase();
  const amt = +c.amount || 0;

  // Match the claim text against the official price-guidance list.
  const seen = new Set();
  let priceNotes = 0, instrumentFlagged = false;
  for (const g of PG) {
    const label = g.kw[0];
    if (seen.has(label)) continue;
    if (!g.kw.some(k => hay.includes(k))) continue;
    seen.add(label);
    if (g.eligible === false) {
      if (g.dated) {
        const after = c.date && c.date >= NONQUAL_DATE;
        push(after ? "fail" : "warn", `"${label}" is on the non-qualifying list (effective ${NONQUAL_DATE}). ` +
          (after ? "Bought on/after that date, so likely ineligible." : "Bought before it, so likely grandfathered — keep the date visible."));
      } else {
        push("fail", `"${label}" is listed Not Eligible in the EFA price guidance.`);
      }
    } else if (g.max && amt > g.max && priceNotes < 3) {
      priceNotes++;
      push("warn", `Amount is over the $${g.max} price-guidance figure for "${label}" — allowed, but be ready to justify it.`);
    } else if (g.ok) {
      push("ok", `"${label}" is on the ClassWallet eligible-items list — keep an itemized receipt and a short note on how the student uses it.`);
    }
    if (g.inst) instrumentFlagged = true;
  }
  if (instrumentFlagged || INSTRUMENT_CATS.some(k => cat.includes(k))) {
    push("warn", "Musical instrument: proof of course enrollment or lesson participation must be submitted with the request (and with any repair/maintenance claim).");
  }

  if (cat.includes("technology")) {
    // The tech cap is counted on the base price (pre-tax, pre-shipping).
    const capAmt = capContribution(c);
    push(capAmt > 1000 ? "warn" : "ok", capAmt > 1000
      ? "Over the $1,000/student/year technology cap (all tech shares it: computers, tablets, printers, headphones, accessories). The cap counts the base price before tax and shipping. Above it needs a documented exception approved in advance."
      : "Counts toward the $1,000/student/year technology cap (base price, before tax and shipping). Note an e-reader counts as a tablet — you can't claim both.");
  }
  if (cat.includes("extra-curricular") || cat.includes("field trip") || cat.includes(" pe")) {
    push("warn", `Draws from the 25% extracurricular/PE/field-trip cap (~$${CAP_25}/student this year). Memberships and family passes count here — split a family pass across the students who use it.`);
  }
  if (cat.includes("travel") || cat.includes("mileage") || cat.includes("transportation")) {
    // Mileage draws from one of two different 25% caps depending on the destination:
    // a field trip counts against the EXTRACURRICULAR cap, everything else (approved
    // class, school, tutor, therapy, EC activity) counts against the TRANSPORTATION cap.
    if (/field\s*trip/.test(hay)) {
      push("warn", `Mileage to a field trip is reimbursed at $${FUNDING.mileageRate}/mile but draws from the 25% EXTRACURRICULAR cap (~$${CAP_25}/student), NOT the transportation cap. Attach a completed mileage log (dates, destinations, miles) plus proof of attendance.`);
    } else {
      push("warn", `Mileage to and from an approved class, school, tutor, therapy, or extracurricular activity is reimbursed at $${FUNDING.mileageRate}/mile and draws from the 25% transportation cap (~$${CAP_25}/student). (A field trip is the exception — that mileage comes out of the extracurricular cap instead.) Attach a completed mileage log with dates, destinations, and miles.`);
    }
  }
  if (cat.includes("curriculum")) {
    push("ok", "Core curriculum from any store is always 100% reimbursable — include an itemized receipt; a bank/card statement showing the charge cleared makes it airtight.");
  }
  if (cat.includes("furniture") || /\b(desk|chair)\b/.test(hay)) {
    push("ok", `Desks and chairs (under Educational Supplies): one desk (≤$${FUNDING.deskMax}) and one chair (≤$${FUNDING.chairMax}) per student. No gaming or storage furniture.`);
  }

  // Specific high-frequency items with exact ADE rules.
  if (/chicken\s*coop|chicken\s*enclosure|rabbit\s*hutch|quail\s*(?:cage|pen|coop|hutch)|animal\s*(?:enclosure|pen|hutch|coop|husbandry)/.test(hay)) {
    push("warn", "Animal-husbandry enclosures — a chicken coop, rabbit hutch, or quail cage — are approved up to 50 sq ft AND under $300, and only WITH a curriculum that supports it. It's ONE per family/home and you must CHOOSE ONE type: you can fund a coop OR a rabbit hutch OR a quail cage, not more than one. Split the cost across all funded students in the lessons. Buy the enclosure and curriculum via Direct Pay from Lavender Vibes, Sunny Sprouts Education, or Learning Among the Pines, or do reimbursement instead (a pre-approval is recommended). It's the enclosure that's funded (with curriculum) — 'just the hutch,' same as a coop.");
  }
  if (/raised\s*garden\s*bed|garden\s*bed/.test(hay)) {
    push("warn", "A raised garden bed is approved up to $100 WITH a curriculum that supports the need. Soil, seeds, and plants for the lessons are reimbursable up to a combined $100 max. You can buy a bed and curriculum via Direct Pay from Lavender Vibes, Sunny Sprouts Education, or Learning Among the Pines, or do reimbursement instead (a pre-approval is recommended).");
  }

  // Theater performances (including live theater) are now banned in Arkansas.
  // Targets attending performances / tickets — not a student's own drama class.
  const theaterPerf =
    (/(theater|theatre)/.test(hay) && /(performance|show|production|play|musical|ticket|matinee|broadway|admission|attend|see )/.test(hay))
    || /live\s+(theater|theatre)/.test(hay)
    || /\bmatinee\b/.test(hay) || /\bbroadway\b/.test(hay) || /\bplay tickets\b/.test(hay)
    || /tickets?\s+(to|for)\s+(a\s+|the\s+)?(play|musical)\b/.test(hay);
  if (theaterPerf && !/(class|lesson|camp|course|instruction|workshop|tuition|program)/.test(hay))
    push("fail", "Theater performances — including live theater — are no longer reimbursable in Arkansas. Tickets to and admission for plays, musicals, and productions don't qualify.");

  // 3D printer filament: up to $300/year with a curriculum, no questions asked;
  // over $300/year needs an ordinary-and-necessary justification.
  if (/\bfilament\b/.test(hay)) {
    push("ok", "3D printer filament is approved up to $300/year WITH a supporting course or curriculum — no extra questions at or under $300. If your filament for the year goes over $300, the office will want specifics on how the extra is ordinary and necessary. (It's a consumable supply, separate from the 3D printer's tech-cap cost.)");
  }

  // Cricut / cameras are educational supplies (CTE), NOT technology — they do not
  // count toward the $1,000 tech cap. Flag if someone filed them as technology.
  if (/\bcricut\b|vinyl cutter|silhouette (?:cameo|machine)/.test(hay)) {
    push(cat.includes("technology") ? "warn" : "ok", "A Cricut / vinyl cutter is an educational supply (CTE), NOT technology — it does NOT count toward the $1,000 tech cap. File it under Educational Supplies. ADE price guidance is about $200.");
  }
  if (/\bcamera\b/.test(hay) && !/microscope/.test(hay)) {
    push(cat.includes("technology") ? "warn" : "ok", "A camera is an educational supply (CTE), NOT technology — it does NOT count toward the $1,000 tech cap. ADE price guidance for a camera with accessories is about $700.");
  }

  // Keyword guidance that cuts across categories.
  if (/(internet|wi-?fi|broadband)/.test(hay) && /(month|service|bill|subscription|fee|plan)/.test(hay))
    push("fail", "Internet service fees aren't reimbursable — only equipment used to access the internet. (For service costs, look at the federal Affordable Connectivity Program.)");
  if (/(membership|family pass|season pass|zoo|museum)/.test(hay))
    push("warn", "Memberships/passes are extracurricular — they come from the 25% cap. Buy a child-only pass, or split a family pass across your funded students.");
  if (/\bused\b|second-?hand|pre-?owned|refurbished/.test(hay))
    push("warn", "Used items can be reimbursed, but follow ADE's used-item rules — keep proof of the item, its condition, and what you paid.");
  // Anything bought from a streaming company is never reimbursable in Arkansas —
  // subscriptions AND one-time title purchases/rentals — no matter how educational.
  // ADE confirmed even a documentary required for a lesson, bought/rented through a
  // streaming company because that's the only way to see it, does not qualify.
  // Checked before the general subscription note so "it's educational" can't soften it.
  const physicalMedia = /(dvd|blu-?ray|disc|physical copy|boxed set|box set)/.test(hay);
  const streamPlatform = /(netflix|hulu|disney\s*\+|disney plus|amazon prime|prime video|amazon video|amazon instant video|hbo\s*max|paramount\s*\+|peacock|apple tv|itunes|google play movie|youtube movie|youtube tv|sling tv|vudu|fandango at home|video on demand|\bvod\b|streaming service|streaming subscription)/.test(hay);
  const streamTitleBuy = /(movie|film|documentary|docuseries|feature film|mini-?series)/.test(hay)
    && /(rent|rental|renting|buy|bought|purchase|download|stream|streaming|digital)/.test(hay)
    && /(digital|online|stream|download|on demand|\bvod\b|apple tv|itunes|amazon|prime|google play|vudu|rent)/.test(hay);
  if (!physicalMedia && (streamPlatform || streamTitleBuy))
    push("fail", "Streaming purchases aren't reimbursable in Arkansas — subscriptions and one-time buys or rentals of a title alike (Netflix, Amazon Prime / Prime Video, Hulu, Disney+, Apple TV/iTunes, and any other streaming company). ADE has confirmed this even for a documentary or film required for a lesson that can only be viewed by buying it. (A physical DVD or a title inside an approved curriculum is a separate question.)");
  else if (/subscription/.test(hay) && !cat.includes("technology"))
    push("warn", "Subscriptions are approved case-by-case (reimbursement-only for some). Check it against the ADE approved-subscription list before relying on it.");
  // Monthly / auto-billing subscriptions: the vendor often sends a billing
  // AGREEMENT, not a receipt — it doesn't show the payment method or the actual
  // charge, so proof of payment is missing.
  if (/subscription|auto-?bill|recurring|\bmonthly\b|per month|\/mo\b|time\s?4\s?learning|time for learning/.test(hay))
    push("warn", "Monthly/subscription reimbursement: if the vendor only sends an agreement or contract that doesn't SHOW the actual payment (no payment method, no charge, no $0 balance), that isn't a valid receipt by itself. Include a redacted bank or card statement showing the DATE and the actual charge. (Time4Learning is a common example — their document is a billing agreement, not a receipt.)");

  return out;
}

// ---------------------------------------------------------------------------
// Co-curricular course checklist (Arkansas EFA, 6 CAR § 35-102).
// A class must meet ALL ten requirements to be approved as co-curricular.
// Each requirement pairs with the document a family can send in as evidence.
// ---------------------------------------------------------------------------
export const COCURRICULAR = {
  source:
    "6 CAR § 35-102 (Definitions). All expenses must also be ordinary and necessary under § 35-114 and § 35-115.",
  intro:
    "Use this before you enroll. A class must meet all ten requirements to be approved as a co-curricular course. Check each box and gather the matching document to send in with the expense.",
  requirements: [
    { id: "extends",   requirement: "It builds on or extends your student's main academic program",
      doc: "A short note from you, or the page of your education plan, showing how this course fits your student's program for the year." },
    { id: "academic",  requirement: "It contributes to your student's academic development",
      doc: "The course description showing what skills or knowledge your student will gain." },
    { id: "structured", requirement: "It teaches structured content in an instructional setting",
      doc: "The class schedule plus a description of where it meets: classroom, studio, lab, or live online class." },
    { id: "standards", requirement: "It lines up with academic standards, educational goals, or subject-area skills",
      doc: "The part of the syllabus that lists the standards or skills covered, or the provider's written statement of what the course aligns to." },
    { id: "noncore",   requirement: "It is not one of your student's required core subjects",
      doc: "Your education plan or school course list showing this course is in addition to the core subjects." },
    { id: "subject",   requirement: "It has a written academic connection to a recognized subject area",
      doc: "The course title and description naming the subject, e.g. Dance, Spanish, or Computer Science." },
    { id: "instructor", requirement: "The instructor knows the subject",
      doc: "The instructor's bio, resume, degree, certification, or a short summary of their experience in the subject." },
    { id: "design",    requirement: "It has real instructional design",
      doc: "The syllabus, the written learning objectives, and a description of how students are graded or assessed — together showing what your student will know or be able to do by the end. A weekly list of skills to be practiced is not enough." },
    { id: "plan",      requirement: "It supports the academic goals in your student's education plan or school curriculum",
      doc: "The part of your education plan or your school's curriculum outline that includes this course." },
    { id: "comparable", requirement: "It is the kind of course Arkansas public schools offer",
      doc: "The name of the comparable public-school course, if you know it. If unsure, tell the program the subject and they will check." },
  ],
  warnings: [
    "A document called a \"syllabus\" is not automatically enough. Many providers hand out a weekly schedule of skills — that says what the class will do, not what your student will learn or how anyone will know they learned it. Ask whether the document states learning objectives, connects to a subject area, and explains how progress is assessed. If not, the class is likely extracurricular.",
    "One document often covers several rows. A complete syllabus with learning objectives, an assessment plan, and an instructor bio can satisfy most of this list on its own. Ask your provider for it before you enroll.",
    "If your class cannot meet every requirement, it may still qualify. Structured classes without a syllabus or assessments are often approved as extracurricular activities instead — contact the program if you are unsure which category fits.",
  ],
};

// Arkansas EFA extracurricular-activity checklist (6 CAR § 35-102). An activity
// must meet ALL SIX to be approved as an extracurricular activity.
export const EXTRACURRICULAR = {
  source:
    "6 CAR § 35-102 (Definitions). All expenses must also be ordinary and necessary under § 35-114 and § 35-115.",
  intro:
    "Use this before you enroll. An activity must meet all six requirements to be approved as an extracurricular activity. Check each box and gather the matching document to send in with the expense.",
  requirements: [
    { id: "develop", requirement: "It supports your student's personal, physical, social, or civic development",
      doc: "The program description showing what the activity builds in the students who take part." },
    { id: "outside", requirement: "It happens outside your student's academic subjects",
      doc: "A short note from you confirming this is in addition to your student's academic program, not part of it." },
    { id: "structure", requirement: "It has an organized structure",
      doc: "The published schedule or season calendar, plus the participation rules, attendance policy, or code of conduct." },
    { id: "purpose", requirement: "It has a developmental purpose",
      doc: "The program's own statement of its goals, such as building discipline, physical health, teamwork, responsibility, or civic engagement." },
    { id: "active", requirement: "Your student actively and constantly takes part",
      doc: "Registration or enrollment confirmation showing your student is a participant, not a spectator or occasional visitor." },
    { id: "adult", requirement: "An adult who is not the parent leads it",
      doc: "The name and role of the coach, instructor, or mentor. This person cannot be your student's parent." },
  ],
  exclusions: [
    "Sports that restrict or limit participation based on tryouts or ability are NOT extracurricular activities under the rule.",
    "For competitive sports, equipment costs and travel costs are never covered, even when the activity itself qualifies.",
    "Dues and registration fees for community or homeschool leagues that do NOT exclude students based on tryouts or ability ARE covered.",
  ],
  capNote:
    "Extracurricular activities share a 25% limit with physical-education activities and educational field trips: together they cannot exceed twenty-five percent of your student's annual account funds. Plan the year with that limit in mind.",
  warnings: [
    "If the class is built like a course — with a syllabus, learning objectives, and assessments — use the co-curricular course checklist instead; co-curricular courses are not subject to the 25% limit.",
  ],
};

// Evaluate a co-curricular class against the checklist.
// `checkedIds` is an array of requirement ids the family has confirmed.
export function checkCocurricular(checkedIds) {
  const ids = new Set(checkedIds || []);
  const met = COCURRICULAR.requirements.filter(r => ids.has(r.id));
  const missing = COCURRICULAR.requirements.filter(r => !ids.has(r.id));
  return {
    total: COCURRICULAR.requirements.length,
    metCount: met.length,
    missing,
    qualifies: missing.length === 0,
    likelyExtracurricular: !ids.has("design") || !ids.has("standards"),
  };
}

export function checkExtracurricular(checkedIds) {
  const ids = new Set(checkedIds || []);
  const met = EXTRACURRICULAR.requirements.filter(r => ids.has(r.id));
  const missing = EXTRACURRICULAR.requirements.filter(r => !ids.has(r.id));
  return {
    total: EXTRACURRICULAR.requirements.length,
    metCount: met.length,
    missing,
    qualifies: missing.length === 0,
  };
}

function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function ordinal(g) {
  const n = parseInt(g, 10);
  if (isNaN(n)) return String(g || "");
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Smart built-in generator: specific, concrete, 2–3 sentences tuned to the
// category. Kept short on purpose — reviewers dislike generic "benefits of X" essays.
export function draftReasoning(c, kid) {
  const nm = (kid && kid.first_name) || "my student";
  const gradePhrase = (kid && kid.grade) ? `${ordinal(kid.grade)}-grade ` : "";
  const setting = (kid && kid.setting) || "homeschool";
  const where = setting === "homeschool" ? "our homeschool"
    : (kid && kid.school_name ? kid.school_name : "school");
  const itemList = (c.items || "").split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  const itemsPhrase = itemList.slice(0, 6).join(", ");
  const subjects = (kid && kid.subjects) ? kid.subjects : "";
  const cat = (c.category || "").toLowerCase();

  let s1 = itemsPhrase
    ? `${cap(itemsPhrase)} ${itemList.length > 1 ? "are" : "is"} for ${nm}'s ${gradePhrase}coursework in ${where}`
    : `This expense is for ${nm}'s ${gradePhrase}coursework in ${where}`;
  if (subjects) s1 += `, which this year covers ${subjects}`;
  s1 += ".";

  let s2;
  if (cat.includes("curriculum")) s2 = `${nm} works through ${itemsPhrase ? "these texts" : "this curriculum"} as the core of daily lessons.`;
  else if (cat.includes("technology")) s2 = `${nm} uses it for assignments, research, and online classes.`;
  else if (cat.includes("supplies")) s2 = `${nm} uses ${itemsPhrase ? "these" : "these supplies"} in daily lessons and hands-on work.`;
  else if (cat.includes("instrument")) s2 = `${nm} plays it for the music class ${nm} is enrolled in this year.`;
  else if (cat.includes("co-curricular") || cat.includes("instructional")) s2 = `It supports the structured, graded course ${nm} is enrolled in this year.`;
  else if (cat.includes("extra-curricular") || cat.includes("field") || cat.includes("travel") || cat.includes("mileage")) s2 = `It supports an approved activity that reinforces ${nm}'s learning this year.`;
  else if (cat.includes("uniform")) s2 = `${nm} is required to wear it for ${where}.`;
  else if (cat.includes("testing")) s2 = `It covers the standardized testing ${nm} is required to complete this year.`;
  else if (cat.includes("tutoring")) s2 = `${nm} works with the tutor to strengthen these subjects.`;
  else s2 = `${nm} uses ${itemsPhrase ? "these items" : "it"} directly for lessons and coursework this year.`;

  const note = c.purpose ? " " + c.purpose.trim().replace(/\.?$/, ".") : "";
  return `${s1} ${s2}${note}`;
}
