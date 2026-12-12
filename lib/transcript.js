// Grade Tracker (grades 6–12) + High School Transcript.
//
// Everything above the PDF section is pure (no browser, no jspdf) so it can be
// unit-tested with `npm test`. The PDF builders load jspdf dynamically, the same
// way lib/syllabus.js does.

// ---------------------------------------------------------------------------
// Reference lists
// ---------------------------------------------------------------------------

export const GRADE_LEVELS = [6, 7, 8, 9, 10, 11, 12];
export const TERMS = ["Full Year", "Fall", "Spring", "Summer"];
export const SUBJECT_AREAS = [
  "English", "Math", "Science", "Social Studies", "Foreign Language",
  "Fine Arts", "Electives", "PE/Health", "Bible/Other",
];
export const COURSE_LEVELS = ["Standard", "Honors", "AP", "Dual Enrollment"];
export const LETTER_GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F", "P", "IP"];

// Grades that never enter the GPA. P earns credit; IP earns nothing yet.
export const NON_GPA_GRADES = ["P", "IP"];

// Weighted GPA bonus by course level.
export const LEVEL_BONUS = { Standard: 0, Honors: 0.5, AP: 1.0, "Dual Enrollment": 1.0 };

// Standard 10-point scale (A = 90–100) on a 4.0 scale, with plus/minus.
export const DEFAULT_GRADING_SCALE = [
  { letter: "A+", min: 97, points: 4.0 },
  { letter: "A", min: 93, points: 4.0 },
  { letter: "A-", min: 90, points: 3.7 },
  { letter: "B+", min: 87, points: 3.3 },
  { letter: "B", min: 83, points: 3.0 },
  { letter: "B-", min: 80, points: 2.7 },
  { letter: "C+", min: 77, points: 2.3 },
  { letter: "C", min: 73, points: 2.0 },
  { letter: "C-", min: 70, points: 1.7 },
  { letter: "D+", min: 67, points: 1.3 },
  { letter: "D", min: 63, points: 1.0 },
  { letter: "D-", min: 60, points: 0.7 },
  { letter: "F", min: 0, points: 0 },
];

// Same 10-point ranges, whole letters only (A = 4, B = 3, ...). Many homeschool
// families use this simpler version.
export const WHOLE_LETTER_SCALE = DEFAULT_GRADING_SCALE.map(r => ({
  ...r,
  points: r.letter === "F" ? 0 : ({ A: 4, B: 3, C: 2, D: 1 })[r.letter[0]],
}));

export const SCALE_PRESETS = [
  { id: "plusminus", label: "10-point with +/- (A- = 3.7)", scale: DEFAULT_GRADING_SCALE },
  { id: "whole", label: "10-point, whole letters (A = 4, B = 3)", scale: WHOLE_LETTER_SCALE },
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

const round2 = (n) => Math.round(n * 100) / 100;

// A usable grading scale: the saved one if it looks valid, else the default.
export function normalizeScale(scale) {
  if (!Array.isArray(scale) || scale.length === 0) return DEFAULT_GRADING_SCALE;
  const clean = scale
    .filter(r => r && typeof r.letter === "string" && r.letter.trim())
    .map(r => ({ letter: r.letter.trim().toUpperCase(), min: num(r.min) ?? 0, points: num(r.points) ?? 0 }));
  return clean.length ? clean : DEFAULT_GRADING_SCALE;
}

// The current school year as "2026–2027" (a new year starts July 1).
export function currentSchoolYear(date = new Date()) {
  const y = date.getFullYear();
  const start = date.getMonth() >= 6 ? y : y - 1;
  return `${start}–${start + 1}`;
}

export function gradeLabel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return "Grade";
  return `${n}th Grade`;
}

// Guess a default grade level (6–12) from a kid's free-text grade, e.g. "9" or "9th".
export function gradeFromKid(kid, fallback = 9) {
  const n = parseInt(String(kid?.grade ?? "").replace(/[^0-9]/g, ""), 10);
  return GRADE_LEVELS.includes(n) ? n : fallback;
}

// Courses in 9–12 go on the transcript by default; 6–8 only when a parent
// marks them as high school credit (e.g. 8th-grade Algebra I).
export function defaultIncludeOnHs(gradeLevel) {
  return Number(gradeLevel) >= 9;
}

export function isOnHsTranscript(course) {
  if (!course) return false;
  const flag = course.include_on_hs_transcript;
  if (flag === true || flag === false) return flag;
  return defaultIncludeOnHs(course.grade_level);
}

// A 6–8 course that counts for high school credit (drives the UI badge).
export function isEarlyHsCredit(course) {
  return Number(course?.grade_level) < 9 && isOnHsTranscript(course);
}

export function courseCredits(course) {
  const c = num(course?.credits);
  return c && c > 0 ? c : 0;
}

export function letterOf(course) {
  return String(course?.letter_grade || "").trim().toUpperCase();
}

// Grade points for a letter on the given scale, or null when the grade does
// not count toward GPA (P, IP, blank, or unknown letter).
export function gradePoints(letter, scale = DEFAULT_GRADING_SCALE) {
  const L = String(letter || "").trim().toUpperCase();
  if (!L || NON_GPA_GRADES.includes(L)) return null;
  const row = normalizeScale(scale).find(r => r.letter === L);
  if (row) return row.points;
  const fallback = DEFAULT_GRADING_SCALE.find(r => r.letter === L);
  return fallback ? fallback.points : null;
}

// Suggest a letter for a 0–100 score on the given scale.
export function letterForNumeric(score, scale = DEFAULT_GRADING_SCALE) {
  const n = num(score);
  if (n === null) return "";
  const rows = [...normalizeScale(scale)].sort((a, b) => b.min - a.min);
  const hit = rows.find(r => n >= r.min);
  return hit ? hit.letter : (rows[rows.length - 1]?.letter || "");
}

export function levelBonus(level) {
  return LEVEL_BONUS[level] ?? 0;
}

// Credits actually earned: IP earns nothing yet, F earns nothing, P and every
// passing letter earn full credit.
export function creditsEarned(course) {
  const L = letterOf(course);
  if (!L || L === "IP" || L === "F") return 0;
  return courseCredits(course);
}

export function isInProgress(course) {
  return letterOf(course) === "IP";
}

// ---------------------------------------------------------------------------
// GPA
// ---------------------------------------------------------------------------

// Credit-weighted GPA over a list of courses. P and IP are left out of the
// denominator; F counts as 0.0 with full credits attempted. Weighted GPA adds
// the level bonus (Honors +0.5, AP / Dual Enrollment +1.0) to any grade above F.
export function computeGpa(courses = [], { scale = DEFAULT_GRADING_SCALE, weighted = true } = {}) {
  let gpaCredits = 0, unweightedPts = 0, weightedPts = 0, earned = 0, inProgress = 0;
  for (const c of courses) {
    const cr = courseCredits(c);
    earned += creditsEarned(c);
    if (isInProgress(c)) inProgress += cr;
    const pts = gradePoints(letterOf(c), scale);
    if (pts === null || cr === 0) continue;
    gpaCredits += cr;
    unweightedPts += pts * cr;
    const bonus = weighted && pts > 0 ? levelBonus(c.course_level) : 0;
    weightedPts += (pts + bonus) * cr;
  }
  return {
    unweighted: gpaCredits ? round2(unweightedPts / gpaCredits) : null,
    weighted: weighted && gpaCredits ? round2(weightedPts / gpaCredits) : null,
    gpaCredits: round2(gpaCredits),
    creditsEarned: round2(earned),
    creditsInProgress: round2(inProgress),
  };
}

export function formatGpa(g) {
  return g === null || g === undefined ? "N/A" : Number(g).toFixed(2);
}

export function formatCredits(c) {
  const n = Number(c) || 0;
  return n.toFixed(2);
}

const sortCourses = (a, b) =>
  (Number(a.grade_level) - Number(b.grade_level)) ||
  ((a.sort_order ?? 1e9) - (b.sort_order ?? 1e9)) ||
  String(a.created_at || "").localeCompare(String(b.created_at || ""));

// Group courses by grade level with per-grade subtotals.
//   mode "transcript": only courses that count for high school credit
//   mode "record":     every course, grades 6–12
// Cumulative totals are always high school only.
export function summarizeTranscript(courses = [], { scale = DEFAULT_GRADING_SCALE, weighted = true, mode = "transcript" } = {}) {
  const opts = { scale, weighted };
  const all = [...courses].sort(sortCourses);
  const hs = all.filter(isOnHsTranscript);
  const shown = mode === "record" ? all : hs;
  const byGrade = new Map();
  for (const c of shown) {
    const g = Number(c.grade_level);
    if (!byGrade.has(g)) byGrade.set(g, []);
    byGrade.get(g).push(c);
  }
  const groups = [...byGrade.entries()].sort((a, b) => a[0] - b[0]).map(([grade, list]) => {
    const years = [...new Set(list.map(c => c.school_year).filter(Boolean))];
    return { grade, label: gradeLabel(grade), years, courses: list, totals: computeGpa(list, opts) };
  });
  return { groups, cumulative: computeGpa(hs, opts), hsCourseCount: hs.length };
}

// ---------------------------------------------------------------------------
// Profile defaults
// ---------------------------------------------------------------------------

export function kidFullName(kid) {
  return [kid?.first_name, kid?.last_name].filter(Boolean).join(" ").trim();
}

// A transcript profile with every field present, prefilled from the kid.
export function profileDefaults(kid, saved = null) {
  const base = {
    student_full_name: kidFullName(kid),
    date_of_birth: "",
    graduation_date: "",
    school_name: kid?.school_name || "",
    school_address: "",
    school_phone: "",
    school_email: "",
    administrator_name: "",
    grading_scale: DEFAULT_GRADING_SCALE,
    weighted_gpa_enabled: true,
    test_scores: [],
    notes: "",
  };
  if (!saved) return base;
  const out = { ...base };
  for (const k of Object.keys(base)) {
    if (saved[k] !== null && saved[k] !== undefined && saved[k] !== "") out[k] = saved[k];
  }
  out.weighted_gpa_enabled = saved.weighted_gpa_enabled !== false;
  out.grading_scale = normalizeScale(saved.grading_scale);
  out.test_scores = Array.isArray(saved.test_scores) ? saved.test_scores : [];
  return out;
}

// ---------------------------------------------------------------------------
// PDF (US Letter, portrait, points)
// ---------------------------------------------------------------------------

const C = {
  navy: [22, 50, 78], gold: [198, 138, 28], ink: [30, 34, 42], muted: [113, 118, 127],
  rule: [214, 218, 224], tint: [238, 242, 247], zebra: [249, 250, 252],
};

function issueDateLabel(d = new Date()) {
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function fmtDob(v) {
  if (!v) return "";
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(v);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

export function transcriptFileName(profile, kid, mode = "transcript") {
  const name = (profile?.student_full_name || kidFullName(kid) || "Student").trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return mode === "record" ? `Grades-6-12-Summary-${name}.pdf` : `Transcript-${name}.pdf`;
}

// Build the official transcript (mode "transcript") or the grades 6–12 record
// (mode "record"). Returns a jsPDF doc; the caller calls doc.save().
export async function buildTranscriptPdf({ profile: rawProfile, kid, courses = [], mode = "transcript", issueDate = new Date() }) {
  const { jsPDF } = await import("jspdf");
  const profile = profileDefaults(kid, rawProfile);
  const scale = normalizeScale(profile.grading_scale);
  const weighted = profile.weighted_gpa_enabled !== false;
  const summary = summarizeTranscript(courses, { scale, weighted, mode });
  const cum = summary.cumulative;
  const isRecord = mode === "record";

  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth();   // 612
  const H = doc.internal.pageSize.getHeight();  // 792
  const M = 50;
  const CW = W - M * 2;
  const BOTTOM = H - 46; // footer lives below this
  const studentName = profile.student_full_name || "Student";
  let y = 0;

  const text = (s, x, yy, o) => doc.text(String(s ?? ""), x, yy, o);
  const font = (face, style, size, color) => { doc.setFont(face, style); doc.setFontSize(size); doc.setTextColor(...color); };

  // ---- Letterhead (first page) ------------------------------------------
  y = 56;
  font("times", "bold", 19, C.navy);
  for (const l of doc.splitTextToSize(profile.school_name || "Home School", CW)) { text(l, W / 2, y, { align: "center" }); y += 21; }
  font("helvetica", "normal", 9.5, C.muted);
  if (profile.school_address) {
    for (const l of doc.splitTextToSize(profile.school_address.replace(/\s*\n\s*/g, ", "), CW)) { text(l, W / 2, y, { align: "center" }); y += 12; }
  }
  const contact = [profile.school_phone, profile.school_email].filter(Boolean).join("   |   ");
  if (contact) { text(contact, W / 2, y, { align: "center" }); y += 12; }
  y += 6;
  doc.setDrawColor(...C.gold); doc.setLineWidth(1.6); doc.line(M, y, W - M, y);
  y += 24;
  font("times", "bold", 15, C.navy);
  text(isRecord ? "ACADEMIC RECORD: GRADES 6–12" : "OFFICIAL HIGH SCHOOL TRANSCRIPT", W / 2, y, { align: "center", charSpace: 1.2 });
  y += 9;
  doc.setDrawColor(...C.gold); doc.setLineWidth(0.6); doc.line(W / 2 - 90, y, W / 2 + 90, y);
  y += 18;

  // ---- Student info block -----------------------------------------------
  const left = [
    ["Student Name", studentName],
    ["Date of Birth", fmtDob(profile.date_of_birth) || "N/A"],
    ["Graduation Date", profile.graduation_date || "N/A"],
    ["Date Issued", issueDateLabel(issueDate)],
  ];
  const right = [
    [isRecord ? "HS GPA (Unweighted)" : "Cumulative GPA (Unweighted)", formatGpa(cum.unweighted)],
    ...(weighted ? [[isRecord ? "HS GPA (Weighted)" : "Cumulative GPA (Weighted)", formatGpa(cum.weighted)]] : []),
    [isRecord ? "HS Credits Earned" : "Total Credits Earned", formatCredits(cum.creditsEarned)],
    ...(cum.creditsInProgress > 0 ? [["Credits In Progress", formatCredits(cum.creditsInProgress)]] : []),
  ];
  const rowsN = Math.max(left.length, right.length);
  const boxH = 16 + rowsN * 15;
  doc.setDrawColor(...C.rule); doc.setLineWidth(0.8); doc.setFillColor(...C.zebra);
  doc.rect(M, y, CW, boxH, "FD");
  const colW = CW / 2;
  const drawPairs = (pairs, x0, labelW) => {
    let yy = y + 18;
    for (const [k, v] of pairs) {
      font("helvetica", "bold", 8.5, C.muted); text(k.toUpperCase(), x0, yy);
      font("helvetica", "normal", 10, C.ink);
      const vv = doc.splitTextToSize(String(v), colW - labelW - 18)[0];
      text(vv, x0 + labelW, yy);
      yy += 15;
    }
  };
  drawPairs(left, M + 12, 100);
  drawPairs(right, M + colW + 8, 152);
  if (isRecord) {
    y += boxH + 12;
    font("helvetica", "italic", 8.5, C.muted);
    text("GPA and credit totals above count high school credit courses only. Courses marked * earned high school credit before 9th grade.", M, y, { maxWidth: CW });
    y += 14;
  } else {
    y += boxH + 20;
  }

  // ---- Course table ------------------------------------------------------
  const cols = [
    { key: "title", label: "Course Title", w: 214 },
    { key: "level", label: "Level", w: 78 },
    { key: "term", label: "Term / Year", w: 112 },
    { key: "grade", label: "Grade", w: 58, align: "center" },
    { key: "credits", label: "Credits", w: CW - 214 - 78 - 112 - 58, align: "right" },
  ];
  const colX = []; { let x = M; for (const c of cols) { colX.push(x); x += c.w; } }
  const cellX = (i) => cols[i].align === "right" ? colX[i] + cols[i].w - 6 : cols[i].align === "center" ? colX[i] + cols[i].w / 2 : colX[i] + 6;

  const newPage = () => {
    doc.addPage();
    y = 44;
    font("times", "bold", 11, C.navy);
    text(profile.school_name || "Home School", M, y);
    font("helvetica", "normal", 9, C.muted);
    text(`${studentName}  |  ${isRecord ? "Academic Record" : "Official Transcript"} (continued)`, W - M, y, { align: "right" });
    y += 8;
    doc.setDrawColor(...C.gold); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
    y += 18;
  };

  const groupHeader = (g, cont = false) => {
    doc.setFillColor(...C.navy); doc.rect(M, y, CW, 18, "F");
    font("helvetica", "bold", 9.5, [255, 255, 255]);
    let label = g.label;
    if (g.grade < 9) label += isRecord ? "" : " (High School Credit)";
    if (cont) label += " (continued)";
    text(label.toUpperCase(), M + 6, y + 12.5, { charSpace: 0.4 });
    if (g.years.length) { font("helvetica", "normal", 9, [214, 224, 240]); text(g.years.join(", "), W - M - 6, y + 12.5, { align: "right" }); }
    y += 18;
    doc.setFillColor(...C.tint); doc.rect(M, y, CW, 15, "F");
    font("helvetica", "bold", 8, C.navy);
    cols.forEach((c, i) => text(c.label.toUpperCase(), cellX(i), y + 10.5, { align: c.align || "left" }));
    y += 15;
  };

  const gradeCell = (c) => {
    const L = letterOf(c) || "N/A";
    const n = num(c.numeric_grade);
    return n !== null && !NON_GPA_GRADES.includes(L) ? `${L} (${Math.round(n)})` : L;
  };

  if (summary.groups.length === 0) {
    font("helvetica", "italic", 10, C.muted);
    text(isRecord ? "No courses recorded yet." : "No high school courses recorded yet.", M, y + 4);
    y += 24;
  }

  for (const g of summary.groups) {
    // Keep the header with at least two rows.
    if (y + 18 + 15 + 32 > BOTTOM) newPage();
    groupHeader(g);
    g.courses.forEach((c, idx) => {
      font("helvetica", "normal", 9.5, C.ink);
      const mark = isRecord && isEarlyHsCredit(c) ? " *" : "";
      const titleLines = doc.splitTextToSize(`${c.course_title || "Untitled course"}${mark}`, cols[0].w - 12).slice(0, 2);
      const rowH = 6 + titleLines.length * 11.5;
      if (y + rowH > BOTTOM - 20) { newPage(); groupHeader(g, true); font("helvetica", "normal", 9.5, C.ink); }
      if (idx % 2 === 1) { doc.setFillColor(...C.zebra); doc.rect(M, y, CW, rowH, "F"); }
      const base = y + 12;
      titleLines.forEach((l, i) => text(l, cellX(0), base + i * 11.5));
      font("helvetica", "normal", 9, C.ink);
      text(c.course_level || "Standard", cellX(1), base);
      text([c.term, c.school_year].filter(Boolean).join(" ") || "N/A", cellX(2), base);
      font("helvetica", "bold", 9.5, C.ink);
      text(gradeCell(c), cellX(3), base, { align: "center" });
      font("helvetica", "normal", 9.5, C.ink);
      const cr = isInProgress(c) ? `(${formatCredits(courseCredits(c))})` : formatCredits(creditsEarned(c));
      text(cr, cellX(4), base, { align: "right" });
      y += rowH;
      doc.setDrawColor(...C.rule); doc.setLineWidth(0.4); doc.line(M, y, W - M, y);
    });
    // Subtotal row
    if (y + 16 > BOTTOM) newPage();
    const t = g.totals;
    font("helvetica", "bold", 8.5, C.navy);
    const gpaTxt = `GPA ${formatGpa(t.unweighted)}${weighted ? `  |  Weighted ${formatGpa(t.weighted)}` : ""}`;
    text(`${g.label} totals:  ${gpaTxt}`, M + 6, y + 12);
    text(`Credits ${formatCredits(t.creditsEarned)}`, W - M - 6, y + 12, { align: "right" });
    y += 26;
  }

  // ---- Grading scale + test scores + notes -------------------------------
  const scaleRows = scale.map(r => {
    const next = [...scale].sort((a, b) => a.min - b.min).find(s => s.min > r.min);
    const hi = next ? next.min - 1 : 100;
    return `${r.letter}  ${r.min}–${hi}  ${Number(r.points).toFixed(1)}`;
  });
  const legendNotes = [
    "P = Pass (credit earned, not counted in GPA).  IP = In Progress (credits in parentheses).",
    weighted ? "Weighted GPA adds +0.5 for Honors and +1.0 for AP and Dual Enrollment courses." : "GPA is unweighted on a 4.0 scale.",
  ];
  const perCol = Math.ceil(scaleRows.length / 4);
  const legendH = 22 + perCol * 11 + 6 + legendNotes.length * 11 + 6;
  if (y + legendH > BOTTOM) newPage();
  doc.setDrawColor(...C.rule); doc.setLineWidth(0.8); doc.rect(M, y, CW, legendH);
  font("helvetica", "bold", 8.5, C.navy); text("GRADING SCALE (4.0)", M + 10, y + 14, { charSpace: 0.4 });
  font("helvetica", "normal", 8.5, C.ink);
  scaleRows.forEach((s, i) => {
    const col = Math.floor(i / perCol), row = i % perCol;
    text(s, M + 10 + col * (CW - 20) / 4, y + 28 + row * 11);
  });
  font("helvetica", "italic", 8, C.muted);
  legendNotes.forEach((n, i) => text(n, M + 10, y + 28 + perCol * 11 + 6 + i * 11));
  y += legendH + 12;

  const tests = (profile.test_scores || []).filter(t => t && (t.test || t.score));
  if (tests.length) {
    const h = 20 + tests.length * 12 + 4;
    if (y + h > BOTTOM) newPage();
    font("helvetica", "bold", 8.5, C.navy); text("STANDARDIZED TEST SCORES", M, y + 4, { charSpace: 0.4 });
    font("helvetica", "normal", 9.5, C.ink);
    tests.forEach((t, i) => {
      const line = [t.test, t.score ? `Score: ${t.score}` : null, t.date ? `Date: ${t.date}` : null, t.details || null].filter(Boolean).join("   |   ");
      text(line, M + 10, y + 18 + i * 12, { maxWidth: CW - 10 });
    });
    y += h + 8;
  }

  if (profile.notes && String(profile.notes).trim()) {
    font("helvetica", "normal", 9.5, C.ink);
    const lines = doc.splitTextToSize(String(profile.notes).trim(), CW - 10);
    if (y + 20 > BOTTOM) newPage();
    font("helvetica", "bold", 8.5, C.navy); text("HONORS, AWARDS & NOTES", M, y + 4, { charSpace: 0.4 });
    y += 18;
    font("helvetica", "normal", 9.5, C.ink);
    for (const l of lines) { if (y > BOTTOM) newPage(); text(l, M + 10, y); y += 12; }
    y += 8;
  }

  // ---- Certification & signature (kept together) -------------------------
  const certH = 114;
  if (y + certH > BOTTOM) newPage();
  y += 8;
  doc.setDrawColor(...C.gold); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
  y += 18;
  font("times", "bold", 11, C.navy); text("CERTIFICATION", M, y, { charSpace: 0.6 });
  y += 15;
  font("times", "italic", 10.5, C.ink);
  const certText = isRecord
    ? "I certify that this record is an accurate account of the academic coursework completed by the above-named student."
    : "I certify that this transcript is an accurate record of the academic coursework completed by the above-named student.";
  for (const l of doc.splitTextToSize(certText, CW)) { text(l, M, y); y += 13; }
  y += 26;
  const sigW = 300, dateX = M + sigW + 40;
  doc.setDrawColor(...C.ink); doc.setLineWidth(0.6);
  doc.line(M, y, M + sigW, y); doc.line(dateX, y, W - M, y);
  font("helvetica", "normal", 8, C.muted);
  text("Administrator Signature", M, y + 11); text("Date", dateX, y + 11);
  y += 28;
  font("helvetica", "normal", 9.5, C.ink);
  text(`Printed Name:  ${profile.administrator_name || "________________________________"}`, M, y);
  text("Title:  Homeschool Administrator", dateX, y);

  // ---- Footer on every page ---------------------------------------------
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...C.rule); doc.setLineWidth(0.4); doc.line(M, H - 34, W - M, H - 34);
    font("helvetica", "normal", 8, C.muted);
    text(`${studentName}  |  ${profile.school_name || "Home School"}`, M, H - 22);
    text(`Page ${p} of ${pages}`, W - M, H - 22, { align: "right" });
  }
  return doc;
}
