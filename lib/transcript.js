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
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = String(v).trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const MAX_CREDITS = 10;
export const MAX_NOTES_CHARS = 600;
export const MAX_TEST_ROWS = 8;
const MAX_HONOR_LINES = 8;

// Fit text on one line at the current font, adding an ellipsis when cut.
function fitText(doc, s, w, keepEllipsis = false) {
  s = String(s || "");
  if (doc.getTextWidth(s) <= w) return s;
  let base = keepEllipsis ? s.replace(/…$/, "") : s;
  while (base.length > 1 && doc.getTextWidth(base + "…") > w) base = base.slice(0, -1);
  return base.trimEnd() + "…";
}

// Credits for print: 1.0, 0.5, 0.25, 0.75 (never rounds a quarter credit to .3 or .8).
export const fmtCr = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return String(Number.isInteger(Math.round(v * 1000) / 100) ? v.toFixed(1) : v.toFixed(2));
};
const fmtCrShort = (n) => fmtCr(n).replace(/^0\./, ".");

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
  return c && c > 0 ? Math.min(c, MAX_CREDITS) : 0;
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

// How weighted GPA is figured.
//   bonus: add +0.5 (Honors) or +1.0 (AP, Dual Enrollment) to the grade points
//   ar5:   Arkansas 5.0 weighted scale (A=5, B=4, C=3, D=2), classes of 2026–2030
//   ar6:   Arkansas 6.0 weighted scale (A=6, B=5, C=4, D=2) for the class of
//          2031 and later, starting with the 2027–28 school year (6 CAR § 96-401(c))
// Sources: DESE memo LS-26-036 (Feb 2026) and 6 CAR pt. 96.
export const WEIGHTING_METHODS = [
  { id: "bonus", label: "Add-on: Honors +0.5, AP and dual credit +1.0", short: "Honors +0.5, AP/DE +1.0" },
  { id: "ar5", label: "Arkansas 5.0 scale for AP and dual credit (A = 5, B = 4, C = 3, D = 2), classes of 2026–2030", short: "Arkansas 5.0 scale" },
  { id: "ar6", label: "Arkansas 6.0 scale for AP and dual credit (A = 6, B = 5, C = 4, D = 2), class of 2031 and later (starts 2027–28)", short: "Arkansas 6.0 scale" },
];
const AR_WEIGHTED = {
  ar5: { A: 5, B: 4, C: 3, D: 2, F: 0 },
  ar6: { A: 6, B: 5, C: 4, D: 2, F: 0 },
};

export function weightingMethod(id) {
  return WEIGHTING_METHODS.find(m => m.id === id) || WEIGHTING_METHODS[0];
}

// Graduation year from "May 2029", "2029", or the student's current grade.
export function graduationYear(profileOrDate, kidGrade, now = new Date()) {
  const m = String(profileOrDate || "").match(/\b(20\d{2})\b/);
  if (m) return Number(m[1]);
  const g = parseInt(String(kidGrade ?? "").replace(/[^0-9]/g, ""), 10);
  if (!Number.isFinite(g) || g < 1 || g > 12) return null;
  const startYear = Number(currentSchoolYear(now).slice(0, 4));
  return startYear + 1 + (12 - g);
}

// Default weighting for a family: Arkansas families get the state's weighted
// scale for the student's graduating class; everyone else gets the add-on.
export function defaultWeightingMethod(state, gradYear) {
  if (String(state || "").toUpperCase() !== "AR") return "bonus";
  if (gradYear && gradYear >= 2031) return "ar6";
  return "ar5";
}

// Weighted grade points for one course (pts = unweighted points from the scale).
export function weightedPoints(course, pts, method = "bonus") {
  if (pts === null || pts === undefined) return null;
  const level = course?.course_level;
  if (!level || level === "Standard" || pts <= 0) return pts;
  const table = AR_WEIGHTED[method];
  if (table) {
    // Arkansas weights AP and concurrent (dual) credit automatically. Honors
    // courses are weighted only when the state approves them, which a
    // home-designed course can't get, so Honors stays on the regular scale.
    if (level === "Honors") return pts;
    const base = letterOf(course)[0];
    return table[base] ?? pts;
  }
  return pts + levelBonus(level);
}

export function weightingNote(method) {
  if (method === "ar5") return "Weighted GPA uses the Arkansas 5.0 scale for AP and dual credit courses (A = 5, B = 4, C = 3, D = 2); Honors courses use the regular scale.";
  if (method === "ar6") return "Weighted GPA uses the Arkansas 6.0 scale for AP and dual credit courses (A = 6, B = 5, C = 4, D = 2); Honors courses use the regular scale.";
  return "Weighted GPA adds +0.5 for Honors and +1.0 for AP and dual credit courses.";
}

// ---------------------------------------------------------------------------
// College (dual / concurrent) credit
// ---------------------------------------------------------------------------

// Arkansas: three semester hours of college credit = one unit of high school
// credit in the same subject (6 CAR § 96-501(d)(1)). One- and two-hour courses
// are suggested as a half credit; parents can change any suggestion.
export function hsCreditsForCollegeHours(hours) {
  const h = num(hours);
  if (!h || h <= 0) return null;
  if (h < 3) return 0.5;
  return Math.min(MAX_CREDITS, Math.floor((h / 3) * 2) / 2);
}

export function collegeHours(course) {
  const h = num(course?.college_credit_hours);
  return h && h > 0 ? h : 0;
}

// College hours earned (passing grades only), in total and by institution.
export function collegeCreditSummary(courses = []) {
  const byInst = new Map();
  let total = 0, inProgress = 0;
  for (const c of courses) {
    const h = collegeHours(c);
    if (!h) continue;
    if (isInProgress(c)) { inProgress += h; continue; }
    if (creditsEarned(c) <= 0) continue;
    total += h;
    const inst = String(c.institution || "").trim() || "College";
    byInst.set(inst, (byInst.get(inst) || 0) + h);
  }
  return { total: round2(total), inProgress: round2(inProgress), byInstitution: [...byInst.entries()].map(([institution, hours]) => ({ institution, hours: round2(hours) })) };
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
export function computeGpa(courses = [], { scale = DEFAULT_GRADING_SCALE, weighted = true, method = "bonus" } = {}) {
  let gpaCredits = 0, unweightedPts = 0, weightedPts = 0, earned = 0, inProgress = 0;
  for (const c of courses) {
    const cr = courseCredits(c);
    earned += creditsEarned(c);
    if (isInProgress(c)) inProgress += cr;
    const pts = gradePoints(letterOf(c), scale);
    if (pts === null || cr === 0) continue;
    gpaCredits += cr;
    unweightedPts += pts * cr;
    weightedPts += (weighted ? weightedPoints(c, pts, method) : pts) * cr;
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
export function summarizeTranscript(courses = [], { scale = DEFAULT_GRADING_SCALE, weighted = true, method = "bonus", mode = "transcript" } = {}) {
  const opts = { scale, weighted, method };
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
    student_address: "",
    student_phone: "",
    student_email: "",
    parent_guardian_name: "",
    date_of_birth: "",
    graduation_date: "",
    school_name: kid?.school_name || "",
    school_address: "",
    school_phone: "",
    school_email: "",
    administrator_name: "",
    grading_scale: DEFAULT_GRADING_SCALE,
    weighted_gpa_enabled: true,
    weighting_method: "bonus",
    test_scores: [],
    notes: "",
    transcript_layout: "grade",
  };
  if (!saved) return base;
  const out = { ...base };
  for (const k of Object.keys(base)) {
    if (saved[k] !== null && saved[k] !== undefined && saved[k] !== "") out[k] = saved[k];
  }
  out.weighted_gpa_enabled = saved.weighted_gpa_enabled !== false;
  out.weighting_method = WEIGHTING_METHODS.some(m => m.id === saved.weighting_method) ? saved.weighting_method : "bonus";
  out.grading_scale = normalizeScale(saved.grading_scale);
  out.test_scores = Array.isArray(saved.test_scores) ? saved.test_scores : [];
  out.transcript_layout = TRANSCRIPT_LAYOUTS.some(l => l.id === saved.transcript_layout) ? saved.transcript_layout : "grade";
  return out;
}

// Student and school details most colleges expect on a homeschool transcript.
export const COLLEGE_INFO_FIELDS = [
  ["student_full_name", "student's legal name"],
  ["date_of_birth", "date of birth"],
  ["student_address", "student address"],
  ["student_phone", "student phone"],
  ["student_email", "student email"],
  ["parent_guardian_name", "parent/guardian"],
  ["school_name", "homeschool name"],
  ["school_address", "school address"],
  ["school_phone", "school phone"],
  ["school_email", "school email"],
  ["administrator_name", "administrator (who signs)"],
  ["graduation_date", "graduation date"],
];

// Which of those are still blank (labels, in display order).
export function missingCollegeInfo(profile = {}) {
  return COLLEGE_INFO_FIELDS.filter(([k]) => !String(profile?.[k] ?? "").trim()).map(([, label]) => label);
}

// ---------------------------------------------------------------------------
// By-subject layout helpers (pure)
// ---------------------------------------------------------------------------

export const TRANSCRIPT_LAYOUTS = [
  { id: "grade", label: "By grade level (each year's classes, year GPA and cumulative GPA)" },
  { id: "subject", label: "By subject (English, Math, Science, ...)" },
];

const SUBJECT_HEADINGS = {
  "Social Studies": "History & Social Studies",
  "PE/Health": "Health & Physical Education",
  "Bible/Other": "Bible & Other",
};

export function subjectHeading(subject) {
  return SUBJECT_HEADINGS[subject] || subject || "Other";
}

// Short tag printed after a course title on the by-subject layout.
export function levelTag(level) {
  return ({ Honors: "H", AP: "AP", "Dual Enrollment": "DE" })[level] || "";
}

// Courses taken at a college or outside provider get footnote markers in
// first-seen order: *, **, ***, ...
export function institutionFootnotes(courses = []) {
  const map = new Map();
  for (const c of [...courses].sort(sortCourses)) {
    const inst = String(c.institution || "").trim();
    if (inst && !map.has(inst)) map.set(inst, "*".repeat(map.size + 1));
  }
  return map;
}

// Courses grouped by subject area in the standard transcript order.
export function subjectSections(courses = []) {
  const by = new Map();
  for (const c of [...courses].sort(sortCourses)) {
    const s = SUBJECT_AREAS.includes(c.subject_area) ? c.subject_area : "Electives";
    if (!by.has(s)) by.set(s, []);
    by.get(s).push(c);
  }
  return SUBJECT_AREAS.filter(s => by.has(s)).map(s => ({ subject: s, heading: subjectHeading(s), courses: by.get(s) }));
}

// Lay subject sections into table columns of `capacity` rows each.
// Each section is a heading row plus one row per course; a blank spacer row
// separates sections within a column. Sections stay whole when they can; a
// section longer than a column continues at the top of the next one under a
// "(cont.)" heading. Returns an array of columns, each an array of rows.
export function flowColumns(sections, capacity, { keepWhole = true } = {}) {
  const cols = [[]];
  const cur = () => cols[cols.length - 1];
  const next = () => cols.push([]);
  for (const sec of sections) {
    const need = 1 + sec.courses.length + (cur().length ? 1 : 0);
    if (keepWhole && cur().length && cur().length + need > capacity && 1 + sec.courses.length <= capacity) next();
    if (cur().length && cur().length + 2 > capacity) next();
    if (cur().length) cur().push({ type: "blank" });
    cur().push({ type: "head", label: sec.heading });
    for (const c of sec.courses) {
      if (cur().length >= capacity) { next(); cur().push({ type: "head", label: `${sec.heading} (cont.)` }); }
      cur().push({ type: "course", course: c });
    }
  }
  return cols;
}

// Best two-column split for one page: the shortest column height (>= half the
// rows) that keeps every section whole. Falls back to `maxRows` (splitting
// sections, possibly more than two columns) when nothing fits.
export function balanceColumns(sections, maxRows) {
  const total = sections.reduce((n, s) => n + 1 + s.courses.length, 0) + Math.max(0, sections.length - 1);
  for (let cap = Math.max(1, Math.ceil(total / 2)); cap <= maxRows; cap++) {
    const cols = flowColumns(sections, cap, { keepWhole: true });
    if (cols.length <= 2 && cols.every(c => c.length <= cap)) return { columns: cols, rows: cap };
  }
  return { columns: flowColumns(sections, maxRows, { keepWhole: false }), rows: maxRows };
}

// Letter ranges for the legend, collapsed to whole letters: "A 90–100".
export function scaleRanges(scale = DEFAULT_GRADING_SCALE) {
  const rows = [...normalizeScale(scale)].sort((a, b) => b.min - a.min);
  const out = [];
  for (const r of rows) {
    const base = r.letter[0];
    const hi = out.length ? out[out.length - 1].min - 1 : 100;
    const last = out[out.length - 1];
    if (last && last.base === base) { last.min = r.min; continue; }
    out.push({ base, min: r.min, max: hi });
  }
  return out.map(o => `${o.base} ${o.min}–${o.max}`);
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
  const raw = (profile?.student_full_name || kidFullName(kid) || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const name = raw.trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "Student";
  return mode === "record" ? `Grades-6-12-Summary-${name}.pdf` : `Transcript-${name}.pdf`;
}

// Build the official transcript (mode "transcript", one page, by grade or by
// subject) or the detailed grades 6–12 record (mode "record"). Returns a jsPDF
// doc; the caller calls doc.save().
export async function buildTranscriptPdf({ profile: rawProfile, kid, courses = [], mode = "transcript", issueDate = new Date(), layout }) {
  const { jsPDF } = await import("jspdf");
  const profile = profileDefaults(kid, rawProfile);
  const useLayout = layout || profile.transcript_layout;
  if (mode === "transcript") return buildOnePageTranscript(jsPDF, { profile, courses, issueDate, by: useLayout === "subject" ? "subject" : "grade" });
  const scale = normalizeScale(profile.grading_scale);
  const weighted = profile.weighted_gpa_enabled !== false;
  const method = profile.weighting_method;
  // From here on this is the grades 6–12 record.
  const summary = summarizeTranscript(courses, { scale, weighted, method, mode: "record" });
  const cum = summary.cumulative;
  const notesMap = institutionFootnotes(summary.groups.flatMap(g => g.courses));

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
  text("ACADEMIC RECORD: GRADES 6–12", W / 2, y, { align: "center", charSpace: 1.2 });
  y += 9;
  doc.setDrawColor(...C.gold); doc.setLineWidth(0.6); doc.line(W / 2 - 90, y, W / 2 + 90, y);
  y += 18;

  // ---- Student info block -----------------------------------------------
  const left = [
    ["Student Name", studentName],
    ["Date of Birth", fmtDob(profile.date_of_birth) || "N/A"],
    ["Parent/Guardian", profile.parent_guardian_name || profile.administrator_name || "N/A"],
    ["Graduation Date", profile.graduation_date || "N/A"],
    ["Date Issued", issueDateLabel(issueDate)],
  ];
  const right = [
    ["HS GPA (Unweighted)", formatGpa(cum.unweighted)],
    ...(weighted ? [["HS GPA (Weighted)", formatGpa(cum.weighted)]] : []),
    ["HS Credits Earned", fmtCr(cum.creditsEarned)],
    ...(cum.creditsInProgress > 0 ? [["Credits In Progress", fmtCr(cum.creditsInProgress)]] : []),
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
  y += boxH + 12;
  font("helvetica", "italic", 8.5, C.muted);
  text("GPA and credit totals above count high school credit courses only. Courses marked (HS) earned high school credit before 9th grade.", M, y, { maxWidth: CW });
  y += 14;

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
    text(fitText(doc, profile.school_name || "Home School", 260), M, y);
    font("helvetica", "normal", 9, C.muted);
    text(`${studentName}  |  Academic Record (continued)`, W - M, y, { align: "right" });
    y += 8;
    doc.setDrawColor(...C.gold); doc.setLineWidth(0.8); doc.line(M, y, W - M, y);
    y += 18;
  };

  const groupHeader = (g, cont = false) => {
    doc.setFillColor(...C.navy); doc.rect(M, y, CW, 18, "F");
    font("helvetica", "bold", 9.5, [255, 255, 255]);
    let label = g.label;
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
    text("No courses recorded yet.", M, y + 4);
    y += 24;
  }

  for (const g of summary.groups) {
    // Keep the header with at least two rows.
    if (y + 18 + 15 + 32 > BOTTOM) newPage();
    groupHeader(g);
    g.courses.forEach((c, idx) => {
      font("helvetica", "normal", 9.5, C.ink);
      const inst = String(c.institution || "").trim();
      const mark = (inst ? ` ${notesMap.get(inst)}` : "") + (isEarlyHsCredit(c) ? " (HS)" : "");
      const titleLines = doc.splitTextToSize(`${c.course_title || "Untitled course"}${mark}`, cols[0].w - 12);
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
      const cr = isInProgress(c) ? `(${fmtCr(courseCredits(c))})` : fmtCr(creditsEarned(c));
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
    text(`Credits ${fmtCr(t.creditsEarned)}`, W - M - 6, y + 12, { align: "right" });
    y += 26;
  }

  // ---- Grading scale + test scores + notes -------------------------------
  const scaleRows = scale.map(r => {
    const next = [...scale].sort((a, b) => a.min - b.min).find(s => s.min > r.min);
    const hi = next ? next.min - 1 : 100;
    return `${r.letter}  ${r.min}–${hi}  ${fmtCr(r.points)}`;
  });
  const legendNotes = [
    "P = Pass (credit earned, not counted in GPA).  IP = In Progress (credits in parentheses).",
    weighted ? weightingNote(method) : "GPA is unweighted on a 4.0 scale.",
    ...[...notesMap.entries()].map(([inst, m]) => `${m} Course taken at ${inst}`),
    ...(() => { const cc = collegeCreditSummary(summary.groups.flatMap(g => g.courses).filter(isOnHsTranscript));
      return cc.total > 0 ? [`College credit earned (dual/concurrent): ${fmtCr(cc.total).replace(/\.0$/, "")} semester hours.`] : []; })(),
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
  const certText = "I certify that this record is an accurate account of the academic coursework completed by the above-named student.";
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

// ---------------------------------------------------------------------------
// One-page transcript, by grade level (default) or by subject
// ---------------------------------------------------------------------------

function shortDate(d = new Date()) {
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
}

function fmtDobShort(v) {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : String(v || "");
}

function buildOnePageTranscript(jsPDF, { profile, courses, issueDate, by = "grade" }) {
  const scale = normalizeScale(profile.grading_scale);
  const weighted = profile.weighted_gpa_enabled !== false;
  const method = profile.weighting_method;
  const hs = courses.filter(isOnHsTranscript);
  const cum = computeGpa(hs, { scale, weighted, method });
  const college = collegeCreditSummary(hs);
  const sections = subjectSections(hs);
  const notesMap = institutionFootnotes(hs);

  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 38, GAP = 16, CW = W - M * 2, COLW = (CW - GAP) / 2;
  const GRID = [150, 150, 150], DARK = [40, 44, 52], HEAD = [222, 226, 232];
  const studentName = profile.student_full_name || "Student";
  const text = (s, x, yy, o) => doc.text(String(s ?? ""), x, yy, o);
  const font = (face, style, size, color = C.ink) => { doc.setFont(face, style); doc.setFontSize(size); doc.setTextColor(...color); };
  const fit = (s, w) => { // one line, ellipsis if needed
    s = String(s || "");
    if (doc.getTextWidth(s) <= w) return s;
    while (s.length > 1 && doc.getTextWidth(s + "…") > w) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  };

  // ---- Title ---------------------------------------------------------------
  let y = 52;
  font("times", "bold", 17, C.navy);
  text("OFFICIAL HIGH SCHOOL TRANSCRIPT", W / 2, y, { align: "center", charSpace: 1.6 });
  y += 8;
  doc.setDrawColor(...C.gold); doc.setLineWidth(1.2); doc.line(W / 2 - 150, y, W / 2 + 150, y);
  doc.setLineWidth(0.4); doc.line(W / 2 - 150, y + 2.5, W / 2 + 150, y + 2.5);
  y += 16;

  // ---- Student / School information boxes ----------------------------------
  // Labeled rows, the way admissions offices expect to read them.
  const LABEL_W = 92, ROW = 11.6;
  const valueW = COLW - LABEL_W - 10;
  const addrLines = (a) => {
    const one = String(a || "").split(/\n+/).map(x => x.trim()).filter(Boolean).join(", ");
    if (!one) return [""];
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.3);
    const lines = doc.splitTextToSize(one, valueW);
    return lines.length > 2 ? [lines[0], fitText(doc, lines.slice(1).join(" "), valueW)] : lines;
  };
  const stuRows = [
    ["Full Name", [studentName], true],
    ["Address", addrLines(profile.student_address)],
    ["Phone", [profile.student_phone || ""]],
    ["Email", [profile.student_email || ""]],
    ["Date of Birth", [fmtDobShort(profile.date_of_birth)]],
    ["Parent/Guardian", [profile.parent_guardian_name || profile.administrator_name || ""]],
  ];
  const schRows = [
    ["Name", [profile.school_name || "Home School"], true],
    ["Address", addrLines(profile.school_address)],
    ["Phone", [profile.school_phone || ""]],
    ["Email", [profile.school_email || ""]],
    ["Administrator", [profile.administrator_name || ""]],
  ];
  const rowsH = (rows) => rows.reduce((h, r) => h + r[1].length * ROW, 0);
  const boxH = 16 + 8 + Math.max(rowsH(stuRows), rowsH(schRows)) + 2;
  const infoBox = (x, title, rows) => {
    doc.setDrawColor(...DARK); doc.setLineWidth(1.1); doc.rect(x, y, COLW, boxH);
    doc.setFillColor(...HEAD); doc.rect(x, y, COLW, 16, "FD");
    font("times", "bold", 10.5, DARK); text(title, x + COLW / 2, y + 11.5, { align: "center", charSpace: 0.3 });
    let ry = y + 16 + 13;
    for (const [label, lines, strong] of rows) {
      font("times", "bold", 7.6, C.muted); text(label.toUpperCase() + ":", x + 6, ry, { charSpace: 0.2 });
      lines.forEach((l, i) => {
        if (strong) font("helvetica", "bold", 10, C.ink); else font("helvetica", "normal", 9.3, C.ink);
        text(fitText(doc, l, valueW), x + LABEL_W, ry + i * ROW);
      });
      ry += lines.length * ROW;
    }
  };
  infoBox(M, "Student Information", stuRows);
  infoBox(M + COLW + GAP, "School Information", schRows);
  y += boxH + 14;

  // ---- Bottom block sizes (needed to size the course tables) ---------------
  const tests = (profile.test_scores || []).filter(t => t && (String(t.test || "").trim() || String(t.score || "").trim())).slice(0, MAX_TEST_ROWS);
  font("helvetica", "normal", 9);
  // Keep honors to a fixed number of lines so the signature block never gets
  // pushed off the page; the last kept line ends with an ellipsis.
  let honors = String(profile.notes || "").slice(0, MAX_NOTES_CHARS).split(/\n+/).map(l => l.trim()).filter(Boolean)
    .flatMap(l => doc.splitTextToSize(l, COLW - 12));
  if (honors.length > MAX_HONOR_LINES) {
    honors = honors.slice(0, MAX_HONOR_LINES);
    honors[MAX_HONOR_LINES - 1] = fitText(doc, honors[MAX_HONOR_LINES - 1] + "…", COLW - 12, true);
  }
  const ROW_B = 12.5;
  const footLines = [
    ...[...notesMap.entries()].map(([inst, m]) => {
      const hrs = college.byInstitution.find(x => x.institution === inst)?.hours;
      return `${m} ${inst}${hrs ? ` (${fmtCr(hrs).replace(/\.0$/, "")} college credit hours earned)` : ""}`;
    }),
    ...(college.total > 0 ? [`College credit earned (dual/concurrent): ${fmtCr(college.total).replace(/\.0$/, "")} semester hours${college.inProgress ? ` (${fmtCr(college.inProgress).replace(/\.0$/, "")} in progress)` : ""}.`] : []),
  ];
  // Legend lines (smaller, muted). They go in whichever column is shorter.
  const legendLines = [
    `Levels: H = Honors, AP = Advanced Placement, DE = dual/concurrent credit.${weighted ? " " + weightingNote(method) : ""}`,
    `Grading scale (4.0): ${scaleRanges(scale).join(", ")}.`,
    "P = Pass (credit, not in GPA). IP = In Progress (credits in parentheses).",
  ];
  font("helvetica", "normal", 8.5);
  const footWrapped = footLines.flatMap(l => doc.splitTextToSize(l, COLW));
  font("helvetica", "normal", 7.8);
  const legendWrapped = legendLines.flatMap(l => doc.splitTextToSize(l, COLW));
  const legendH = legendWrapped.length * 9.5 + 6;
  const gpaBoxH = 34, SUMROW = 18; // summary box: GPA/credits row + dates row
  const testsH = tests.length ? 16 + tests.length * ROW_B + 10 : 0;
  const honorsH = honors.length ? 16 + honors.length * 11 + 6 : 0;
  const rightBase = gpaBoxH + SUMROW + 12 + footWrapped.length * 10;
  // Place honors and the legend in whichever column keeps the bottom block
  // shortest (tests always on the left, the summary box always on the right).
  let best = null;
  for (const honorsRight of [false, true]) for (const legendLeft of [false, true]) {
    if (honorsRight && !honorsH) continue;
    const left = testsH + (honorsRight ? 0 : honorsH) + (legendLeft ? legendH + (testsH || honorsH ? 4 : 0) : 0);
    const right = rightBase + (honorsRight ? 10 + honorsH : 0) + (legendLeft ? 0 : legendH);
    const h = Math.max(left, right);
    if (!best || h < best.h - 0.5) best = { h, honorsRight, legendLeft, left, right };
  }
  const { honorsRight, legendLeft } = best;
  const leftBlockH = best.left, rightBlockH = best.right;
  const bottomBlockH = Math.max(leftBlockH, rightBlockH) + 12;
  const SIGN_H = 84; // certification block
  const PAGE_BOTTOM = H - 36; // room for the frame and validity note

  if (by === "grade") {
    // ---- Courses by grade: one block per year, two blocks side by side ----
    const groups = summarizeTranscript(hs, { scale, weighted, method }).groups;
    let soFar = [];
    for (const g of groups) { soFar = soFar.concat(g.courses); g.cumulative = computeGpa(soFar, { scale, weighted, method }); }
    const gcols = [
      { label: "Course Title", w: COLW - 34 - 34 - 38 },
      { label: "Grade", w: 34 }, { label: "Points", w: 34 }, { label: "Credits", w: 38 },
    ];
    const BAND = 16, TH = 14, SUM = 13, PAIR_GAP = 12;
    const blockFixed = BAND + TH + SUM * 2 + PAIR_GAP;
    const avail = PAGE_BOTTOM - SIGN_H - bottomBlockH - y - 12; // 10pt gap below the blocks + slack
    // Split the year blocks into two columns read top to bottom (9, 10 | 11, 12),
    // choosing the split that keeps the taller column shortest.
    const rowsOf = (list) => list.reduce((n, g) => n + Math.max(1, g.courses.length), 0);
    let split = Math.ceil(groups.length / 2);
    { let best = Infinity;
      for (let k = 1; k < groups.length; k++) {
        const hgt = Math.max(rowsOf(groups.slice(0, k)) * 12 + k * blockFixed, rowsOf(groups.slice(k)) * 12 + (groups.length - k) * blockFixed);
        if (hgt < best) { best = hgt; split = k; }
      } }
    const colGroups = [groups.slice(0, split), groups.slice(split)];
    const fitRowH = Math.min(...colGroups.filter(c => c.length).map(c => (avail - c.length * blockFixed + PAIR_GAP) / rowsOf(c))); // no gap after the last block
    const oneColumnPage = groups.length > 0 && fitRowH >= 10.5;
    const rowH = oneColumnPage ? Math.min(13.5, fitRowH) : 11.5;
    const drawBlock = (x, top, g, nRows) => {
      const xs = []; { let cx = x; for (const c of gcols) { xs.push(cx); cx += c.w; } }
      // Grade band
      doc.setFillColor(...C.navy); doc.rect(x, top, COLW, BAND, "F");
      font("times", "bold", 10.5, [255, 255, 255]);
      text(`${g.label}${g.grade < 9 ? " (High School Credit)" : ""}`.toUpperCase(), x + 5, top + 11.5, { charSpace: 0.3 });
      if (g.years.length) { font("helvetica", "normal", 8.5, [214, 224, 240]); text(g.years.join(", "), x + COLW - 5, top + 11.5, { align: "right" }); }
      let t = top + BAND;
      // Column header
      doc.setFillColor(...HEAD); doc.rect(x, t, COLW, TH, "F");
      font("times", "bolditalic", 9, DARK); text("Course Title", x + 4, t + 10);
      font("times", "bold", 8.5, DARK);
      gcols.slice(1).forEach((c, i) => text(c.label, xs[i + 1] + c.w / 2, t + 10, { align: "center" }));
      t += TH;
      const bodyTop = t;
      // Course rows
      doc.setDrawColor(...GRID); doc.setLineWidth(0.5);
      for (let r = 1; r <= nRows; r++) doc.line(x, t + r * rowH, x + COLW, t + r * rowH);
      for (let i = 1; i < gcols.length; i++) doc.line(xs[i], top + BAND, xs[i], t + nRows * rowH);
      g.courses.forEach((c, r) => {
        const by = t + r * rowH + rowH / 2 + 3.1;
        const tag = levelTag(c.course_level);
        const inst = String(c.institution || "").trim();
        const suffix = `${tag ? ` (${tag})` : ""}${inst ? ` ${notesMap.get(inst)}` : ""}`;
        const raw = c.course_title || "Untitled course";
        let size = 8.4;
        font("helvetica", "normal", size, C.ink);
        while (size > 7 && doc.getTextWidth(raw + suffix) > gcols[0].w - 8) { size -= 0.4; doc.setFontSize(size); }
        text(fit(raw, gcols[0].w - 8 - doc.getTextWidth(suffix)) + suffix, x + 5, by);
        doc.setFontSize(8.4);
        const L = letterOf(c), pts = gradePoints(L, scale);
        text(L || "", xs[1] + gcols[1].w / 2, by, { align: "center" });
        text(pts === null ? "" : fmtCr(pts), xs[2] + gcols[2].w / 2, by, { align: "center" });
        const cr = isInProgress(c) ? `(${fmtCrShort(courseCredits(c))})` : fmtCrShort(creditsEarned(c));
        text(cr, xs[3] + gcols[3].w / 2, by, { align: "center" });
      });
      t += nRows * rowH;
      // Year GPA + running cumulative GPA
      const lines = [
        [`${g.label} GPA`, g.totals, g.totals.creditsEarned],
        ["Cumulative GPA", g.cumulative, g.cumulative.creditsEarned],
      ];
      lines.forEach(([label, tot, credits], i) => {
        const ry2 = t + i * SUM;
        doc.setFillColor(...(i === 0 ? C.zebra : C.tint)); doc.rect(x, ry2, COLW, SUM, "F");
        font("helvetica", "bold", 8.2, i === 0 ? C.ink : C.navy);
        const val = `${formatGpa(tot.unweighted)}${weighted ? `   (Weighted ${formatGpa(tot.weighted)})` : ""}`;
        text(`${label}:  ${val}`, x + 5, ry2 + 9.3);
        text(fmtCr(credits), xs[3] + gcols[3].w / 2, ry2 + 9.3, { align: "center" });
      });
      doc.setDrawColor(...GRID); doc.setLineWidth(0.5); doc.line(x, t + SUM, x + COLW, t + SUM);
      doc.setDrawColor(...DARK); doc.setLineWidth(0.9); doc.line(x, t, x + COLW, t);
      doc.line(x, bodyTop, x + COLW, bodyTop);
      doc.setLineWidth(1.1); doc.rect(x, top, COLW, t + SUM * 2 - top);
      return t + SUM * 2;
    };

    if (!groups.length) {
      font("helvetica", "italic", 10, C.muted);
      text("No high school courses recorded yet.", W / 2, y + 24, { align: "center" });
      y += 50;
    }
    if (oneColumnPage) {
      // Both columns fit above the tests/signature area on page one.
      const ends = colGroups.map((list, ci) => {
        let cy = y;
        for (const g of list) cy = drawBlock(M + ci * (COLW + GAP), cy, g, Math.max(1, g.courses.length)) + PAIR_GAP;
        return cy;
      });
      y = Math.max(...ends) - PAIR_GAP + 8; // trailing gap only between blocks
    } else {
      // Long transcripts: rows of two years side by side, breaking pages between rows.
      for (let i = 0; i < groups.length; i += 2) {
        const a = groups[i], b = groups[i + 1];
        const n = Math.max(1, a.courses.length, b ? b.courses.length : 0);
        if (y + BAND + TH + n * rowH + SUM * 2 > PAGE_BOTTOM - 10 && i > 0) {
          doc.addPage(); y = 50; font("times", "bold", 11, C.navy); text(`${studentName}: Official High School Transcript (continued)`, M, y - 14);
        }
        const bA = drawBlock(M, y, a, n);
        const bB = b ? drawBlock(M + COLW + GAP, y, b, n) : bA;
        y = Math.max(bA, bB) + PAIR_GAP;
      }
    }
    y += 2;
  } else {
  // ---- Course tables -------------------------------------------------------
  const TH = 15; // table header row
  const MIN_ROW = 11.5, MAX_ROW = 13.5;
  const page1Avail = PAGE_BOTTOM - SIGN_H - bottomBlockH - y - TH - 16;
  let { columns, rows } = balanceColumns(sections, Math.max(4, Math.floor(page1Avail / MIN_ROW)));
  if (sections.length === 0) { columns = [[], []]; rows = 6; }
  let rowH = Math.min(MAX_ROW, Math.max(MIN_ROW, page1Avail / rows));
  if (columns.length > 2) { // too long for one page: use full pages for courses
    const fullAvail = PAGE_BOTTOM - 20 - y - TH;
    ({ columns, rows } = balanceColumns(sections, Math.floor(fullAvail / MIN_ROW)));
    rowH = MIN_ROW;
  }
  while (columns.length % 2) columns.push([]);

  const cols = [
    { label: "Course Title", w: COLW - 22 - 32 - 33 - 36 },
    { label: "Yr", w: 22 }, { label: "Grade", w: 32 }, { label: "Points", w: 33 }, { label: "Credits", w: 36 },
  ];
  const drawTable = (x, top, list, nRows) => {
    let cx = x; const xs = cols.map(c => { const v = cx; cx += c.w; return v; });
    const tableH = TH + nRows * rowH;
    // header
    doc.setFillColor(...HEAD); doc.rect(x, top, COLW, TH, "F");
    font("times", "bolditalic", 9.5, DARK); text("Course Title", x + 4, top + 10.8);
    font("times", "bold", 9, DARK);
    cols.slice(1).forEach((c, i) => text(c.label, xs[i + 1] + c.w / 2, top + 10.8, { align: "center" }));
    // grid
    doc.setDrawColor(...GRID); doc.setLineWidth(0.5);
    for (let r = 1; r <= nRows; r++) doc.line(x, top + TH + r * rowH, x + COLW, top + TH + r * rowH);
    for (let i = 1; i < cols.length; i++) doc.line(xs[i], top, xs[i], top + tableH);
    doc.setDrawColor(...DARK); doc.setLineWidth(1.1);
    doc.line(x, top + TH, x + COLW, top + TH);
    doc.rect(x, top, COLW, tableH);
    // rows
    list.forEach((row, r) => {
      const by = top + TH + r * rowH + rowH / 2 + 3.2;
      if (row.type === "head") {
        // Subject headings span the whole row, like a section band.
        const rt = top + TH + r * rowH;
        doc.setFillColor(255, 255, 255); doc.rect(x + 0.6, rt + 0.4, COLW - 1.2, rowH - 0.8, "F");
        font("times", "bold", 9.5, DARK); text(fit(row.label.toUpperCase(), COLW - 8), x + 4, by);
      } else if (row.type === "course") {
        const c = row.course;
        const tag = levelTag(c.course_level);
        const inst = String(c.institution || "").trim();
        const suffix = `${tag ? ` (${tag})` : ""}${inst ? ` ${notesMap.get(inst)}` : ""}`;
        // Shrink a long title a little before cutting it off.
        const raw = c.course_title || "Untitled course";
        let size = 8.4;
        font("helvetica", "normal", size, C.ink);
        while (size > 7 && doc.getTextWidth(raw + suffix) > cols[0].w - 8) { size -= 0.4; doc.setFontSize(size); }
        const title = fit(raw, cols[0].w - 8 - doc.getTextWidth(suffix)) + suffix;
        text(title, x + 5, by);
        doc.setFontSize(8.4);
        const L = letterOf(c);
        const pts = gradePoints(L, scale);
        text(String(c.grade_level || ""), xs[1] + cols[1].w / 2, by, { align: "center" });
        text(L || "", xs[2] + cols[2].w / 2, by, { align: "center" });
        text(pts === null ? "" : fmtCr(pts), xs[3] + cols[3].w / 2, by, { align: "center" });
        const cr = isInProgress(c) ? `(${fmtCrShort(courseCredits(c))})` : fmtCrShort(creditsEarned(c));
        text(cr, xs[4] + cols[4].w / 2, by, { align: "center" });
      }
    });
    return top + tableH;
  };

  if (sections.length === 0) {
    font("helvetica", "italic", 10, C.muted);
    text("No high school courses recorded yet.", W / 2, y + 30, { align: "center" });
  }
  let tableBottom = y;
  for (let p = 0; p < columns.length; p += 2) {
    if (p > 0) { doc.addPage(); y = 50; font("times", "bold", 11, C.navy); text(`${studentName}: Official High School Transcript (continued)`, M, y - 14); }
    const n = Math.max(rows, columns[p].length, columns[p + 1].length);
    const isLast = p + 2 >= columns.length;
    const nRows = isLast ? Math.max(columns[p].length, columns[p + 1].length, sections.length ? 1 : 6) : n;
    tableBottom = Math.max(drawTable(M, y, columns[p], nRows), drawTable(M + COLW + GAP, y, columns[p + 1], nRows));
  }
  y = tableBottom + 14;
  }
  if (y + bottomBlockH + SIGN_H > PAGE_BOTTOM) { doc.addPage(); y = 50; }

  // ---- Left: standardized tests + academic honors --------------------------
  let ly = y;
  if (tests.length) {
    const tw = [COLW - 70 - 70, 70, 70];
    doc.setFillColor(...HEAD); doc.rect(M, ly, COLW, 16, "F");
    font("times", "bold", 10, DARK);
    text("Standardized Tests", M + 4, ly + 11.5);
    text("Date", M + tw[0] + tw[1] / 2, ly + 11.5, { align: "center" });
    text("Score", M + tw[0] + tw[1] + tw[2] / 2, ly + 11.5, { align: "center" });
    font("helvetica", "normal", 9, C.ink);
    tests.forEach((t, i) => {
      const by = ly + 16 + i * ROW_B + 9;
      text(fit(t.test, tw[0] - 8), M + 5, by);
      text(fit(t.date, tw[1] - 6), M + tw[0] + tw[1] / 2, by, { align: "center" });
      text(fit(t.score, tw[2] - 6), M + tw[0] + tw[1] + tw[2] / 2, by, { align: "center" });
    });
    const h = 16 + tests.length * ROW_B;
    doc.setDrawColor(...GRID); doc.setLineWidth(0.5);
    for (let i = 1; i < tests.length; i++) doc.line(M, ly + 16 + i * ROW_B, M + COLW, ly + 16 + i * ROW_B);
    doc.line(M + tw[0], ly, M + tw[0], ly + h); doc.line(M + tw[0] + tw[1], ly, M + tw[0] + tw[1], ly + h);
    doc.setDrawColor(...DARK); doc.setLineWidth(1.1); doc.line(M, ly + 16, M + COLW, ly + 16); doc.rect(M, ly, COLW, h);
    ly += h + 10;
  }
  const drawHonors = (x, top) => {
    const h = 16 + honors.length * 11 + 6;
    doc.setFillColor(...HEAD); doc.rect(x, top, COLW, 16, "F");
    font("times", "bold", 10, DARK); text("Academic Honors & Activities", x + COLW / 2, top + 11.5, { align: "center" });
    font("helvetica", "normal", 9, C.ink);
    honors.forEach((l, i) => text(l, x + 5, top + 16 + 11.5 + i * 11));
    doc.setDrawColor(...DARK); doc.setLineWidth(1.1); doc.line(x, top + 16, x + COLW, top + 16); doc.rect(x, top, COLW, h);
    return top + h;
  };
  if (honors.length && !honorsRight) ly = drawHonors(M, ly);
  const drawLegend = (x, top) => {
    font("helvetica", "normal", 7.8, C.muted);
    legendWrapped.forEach((l, i) => text(l, x, top + 8 + i * 9.5));
    return top + legendH;
  };
  if (legendLeft) ly = drawLegend(M, ly + (ly > y ? 4 : 0));

  // ---- Right: cumulative GPA & credits + footnotes ------------------------
  const rx = M + COLW + GAP;
  let ry = y;
  const cells = [[weighted ? "Unweighted" : "GPA", formatGpa(cum.unweighted)], ...(weighted ? [["Weighted", formatGpa(cum.weighted)]] : []), ["Credits", fmtCr(cum.creditsEarned)]];
  const labelW = 84, cellW = (COLW - labelW) / cells.length;
  doc.setFillColor(...HEAD); doc.rect(rx, ry, COLW, gpaBoxH + SUMROW, "F");
  font("times", "bold", 10, DARK); text("Academic", rx + 6, ry + 14); text("Summary", rx + 6, ry + 26);
  cells.forEach(([lab, val], i) => {
    const cx = rx + labelW + i * cellW;
    doc.setFillColor(255, 255, 255); doc.rect(cx, ry, cellW, gpaBoxH, "FD");
    font("helvetica", "bold", 6.5, C.muted); text(lab.toUpperCase(), cx + cellW / 2, ry + 10, { align: "center" });
    font("helvetica", "bold", 13, C.ink); text(val, cx + cellW / 2, ry + 26, { align: "center" });
  });
  // Dates row: graduation and issue date.
  doc.setFillColor(255, 255, 255); doc.rect(rx, ry + gpaBoxH, COLW, SUMROW, "F");
  font("times", "bold", 7.6, C.muted); text("GRADUATION:", rx + 6, ry + gpaBoxH + 12, { charSpace: 0.2 });
  const gx = rx + 6 + doc.getTextWidth("GRADUATION:") + 11 * 0.2 + 5;
  font("helvetica", "bold", 9.3, C.ink); text(fitText(doc, profile.graduation_date || "", rx + COLW / 2 - gx), gx, ry + gpaBoxH + 12);
  font("times", "bold", 7.6, C.muted); text("DATE ISSUED:", rx + COLW / 2 + 8, ry + gpaBoxH + 12, { charSpace: 0.2 });
  font("helvetica", "bold", 9.3, C.ink); text(shortDate(issueDate), rx + COLW - 6, ry + gpaBoxH + 12, { align: "right" });
  doc.setDrawColor(...GRID); doc.setLineWidth(0.5); doc.line(rx, ry + gpaBoxH, rx + COLW, ry + gpaBoxH);
  doc.setDrawColor(...DARK); doc.setLineWidth(1.1); doc.rect(rx, ry, COLW, gpaBoxH + SUMROW);
  ry += gpaBoxH + SUMROW + 12;
  if (cum.creditsInProgress > 0) {
    font("helvetica", "normal", 8.5, C.muted); text(`Credits in progress: ${fmtCr(cum.creditsInProgress)}`, rx, ry); ry += 10;
  }
  font("helvetica", "normal", 8.5, C.ink);
  footWrapped.forEach(w => { text(w, rx, ry); ry += 10; });
  if (!legendLeft) ry = drawLegend(rx, ry - 8);
  if (honors.length && honorsRight) ry = drawHonors(rx, ry + 4);

  // ---- Certification ------------------------------------------------------
  y = Math.max(ly, ry) + 14;
  if (y + SIGN_H > PAGE_BOTTOM) { doc.addPage(); y = 60; }
  y = Math.max(y, PAGE_BOTTOM - SIGN_H);
  doc.setDrawColor(...C.navy); doc.setLineWidth(1); doc.line(M, y, W - M, y);
  doc.setLineWidth(0.4); doc.line(M, y + 2.5, W - M, y + 2.5);
  font("times", "bold", 9.5, C.navy); text("CERTIFICATION", M, y + 16, { charSpace: 1 });
  font("times", "italic", 8, C.muted); text("Supporting documentation of course work is available upon request.", W - M, y + 16, { align: "right" });
  font("times", "italic", 9.5, C.ink);
  const cert = `I certify that this is the official transcript and an accurate record of the academic coursework completed by ${studentName}.`;
  const certLines = doc.splitTextToSize(cert, CW).slice(0, 2);
  certLines.forEach((l, i) => text(l, M, y + 29 + i * 11));
  const sy = y + 29 + certLines.length * 11 + 18; // signature line
  const sigW = 300, dateX = M + sigW + 30;
  doc.setDrawColor(...DARK); doc.setLineWidth(0.7);
  doc.line(M, sy, M + sigW, sy); doc.line(dateX, sy, W - M, sy);
  font("times", "normal", 8, C.muted);
  text("Signature of School Administrator", M, sy + 10); text("Date", dateX, sy + 10);
  font("times", "bold", 7.6, C.muted); text("PRINTED NAME:", M, sy + 22, { charSpace: 0.2 });
  font("helvetica", "normal", 9.5, C.ink); text(fitText(doc, profile.administrator_name || "", sigW - 70), M + 68, sy + 22);
  font("times", "bold", 7.6, C.muted); text("TITLE:", dateX, sy + 22, { charSpace: 0.2 });
  font("helvetica", "normal", 9.5, C.ink); text("Homeschool Administrator", dateX + 32, sy + 22);

  // Frame, footer, and validity note on every page.
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...C.navy); doc.setLineWidth(1.2); doc.rect(18, 18, W - 36, H - 36);
    doc.setLineWidth(0.4); doc.rect(21.5, 21.5, W - 43, H - 43);
    font("times", "italic", 7.5, C.muted);
    text("This transcript is official only when signed by the school administrator.", M, H - 27);
    if (pages > 1) { font("helvetica", "normal", 7.5, C.muted); text(`${studentName}  |  Page ${p} of ${pages}`, W - M, H - 27, { align: "right" }); }
  }
  return doc;
}
// ---------------------------------------------------------------------------
// Data-entry helpers (pure): suggestions and smart defaults for the builder
// ---------------------------------------------------------------------------

// Common homeschool course names by subject. Used for type-ahead suggestions
// and to fill in the subject automatically.
export const COMMON_COURSES = {
  English: ["English I", "English II", "English III", "English IV", "Composition", "American Literature", "British Literature", "World Literature", "AP English Language", "AP English Literature", "English Comp I"],
  Math: ["Pre-Algebra", "Algebra I", "Geometry", "Algebra II", "Pre-Calculus", "Calculus", "Statistics", "Consumer Math", "AP Calculus AB", "College Algebra"],
  Science: ["Physical Science", "Earth Science", "Biology", "Chemistry", "Physics", "Anatomy & Physiology", "Environmental Science", "Marine Biology", "AP Biology"],
  "Social Studies": ["World History", "US History", "American Government", "Economics", "Civics", "World Geography", "Psychology", "AP US History"],
  "Foreign Language": ["Spanish I", "Spanish II", "Spanish III", "French I", "French II", "Latin I", "Latin II", "American Sign Language I"],
  "Fine Arts": ["Art", "Music", "Band", "Choir", "Drama", "Music Theory", "Photography", "Art History"],
  Electives: ["Logic", "Rhetoric", "Personal Finance", "Computer Science", "Keyboarding", "Life Skills", "Speech", "Driver's Education"],
  "PE/Health": ["Physical Education", "Health", "Health & Nutrition"],
  "Bible/Other": ["Bible", "Worldview", "Church History", "Apologetics"],
};

// Typical courses for each grade, offered as one-tap suggestions.
const TYPICAL_BY_GRADE = {
  6: ["English 6", "Math 6", "Science 6", "History 6"],
  7: ["English 7", "Math 7", "Life Science", "History 7"],
  8: ["English 8", "Pre-Algebra", "Algebra I", "Physical Science", "History 8"],
  9: ["English I", "Algebra I", "Biology", "World History", "Spanish I", "Health"],
  10: ["English II", "Geometry", "Chemistry", "US History", "Spanish II", "Physical Education"],
  11: ["English III", "Algebra II", "Physics", "American Government", "Economics"],
  12: ["English IV", "Pre-Calculus", "Personal Finance", "Anatomy & Physiology"],
};
const HALF_CREDIT = /^(health|american government|government|economics|civics|personal finance|speech|driver'?s education)$/i;

const SUBJECT_RULES = [
  ["English", /\b(english|literature|composition|writing|grammar|language arts|reading)\b/i],
  ["Foreign Language", /\b(spanish|french|latin|german|chinese|mandarin|japanese|greek|asl|sign language|italian|russian)\b/i],
  ["Math", /\b(algebra|geometry|calculus|math|statistics|trigonometry|trig)\b/i],
  ["Science", /\b(biology|chemistry|physics|physical science|science|anatomy|astronomy|botany|zoology|geology)\b/i],
  ["Social Studies", /\b(history|government|civics|economics|geography|psychology|sociology|social studies)\b/i],
  ["PE/Health", /\b(physical education|p\.?e\.?|health|fitness|sports|nutrition)\b/i],
  ["Fine Arts", /\b(art|arts|music|band|choir|orchestra|drama|theater|theatre|photography|piano|painting|drawing|ceramics)\b/i],
  ["Bible/Other", /\b(bible|theology|worldview|apologetics|scripture|catechism)\b/i],
  ["Electives", /\b(logic|rhetoric|finance|computer|programming|coding|keyboarding|speech|debate|driver|life skills|woodworking)\b/i],
];

// Best-guess subject for a course name, or null if nothing matches.
export function suggestSubject(title) {
  const t = String(title || "").trim();
  if (!t) return null;
  for (const [subject, list] of Object.entries(COMMON_COURSES)) {
    if (list.some(x => x.toLowerCase() === t.toLowerCase())) return subject;
  }
  for (const [subject, re] of SUBJECT_RULES) if (re.test(t)) return subject;
  return null;
}

export function suggestedCredits(title) {
  return HALF_CREDIT.test(String(title || "").trim()) ? 0.5 : 1;
}

// Typical courses for a grade the student doesn't already have.
export function suggestedCourses(gradeLevel, existing = []) {
  const have = new Set(existing.map(c => String(c.course_title || "").trim().toLowerCase()));
  return (TYPICAL_BY_GRADE[gradeLevel] || []).filter(t => !have.has(t.toLowerCase()));
}

// The school year a student was (or will be) in a given grade, counting from
// their current grade. "10" now in 2026–2027 means 9th grade was 2025–2026.
export function schoolYearForGrade(kidGrade, targetGrade, now = new Date()) {
  const cur = currentSchoolYear(now);
  const start = Number(cur.slice(0, 4));
  const g = parseInt(String(kidGrade ?? "").replace(/[^0-9]/g, ""), 10);
  if (!Number.isFinite(g) || g < 1 || g > 12) return cur;
  const s = start + (Number(targetGrade) - g);
  return `${s}–${s + 1}`;
}

// Credits earned per subject for high school courses, in standard order.
export function creditsBySubject(courses = []) {
  const totals = new Map();
  for (const c of courses.filter(isOnHsTranscript)) {
    const s = SUBJECT_AREAS.includes(c.subject_area) ? c.subject_area : "Electives";
    totals.set(s, (totals.get(s) || 0) + creditsEarned(c));
  }
  return SUBJECT_AREAS.filter(s => totals.has(s)).map(s => ({ subject: s, credits: round2(totals.get(s)) }));
}
