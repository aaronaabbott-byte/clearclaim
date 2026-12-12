"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  GRADE_LEVELS, TERMS, SUBJECT_AREAS, COURSE_LEVELS, LETTER_GRADES, SCALE_PRESETS, COMMON_COURSES,
  gradeLabel, gradeFromKid, defaultIncludeOnHs, isOnHsTranscript, isEarlyHsCredit,
  letterForNumeric, normalizeScale, profileDefaults, summarizeTranscript, computeGpa, formatGpa,
  formatCredits, creditsEarned, isInProgress, courseCredits, kidFullName, buildTranscriptPdf, transcriptFileName,
  TRANSCRIPT_LAYOUTS, WEIGHTING_METHODS, weightingMethod, defaultWeightingMethod, graduationYear,
  missingCollegeInfo, hsCreditsForCollegeHours, collegeHours, collegeCreditSummary, MAX_CREDITS, MAX_NOTES_CHARS, MAX_TEST_ROWS, suggestSubject, suggestedCredits, suggestedCourses, schoolYearForGrade, creditsBySubject,
} from "@/lib/transcript";

const fl = { fontSize: 11.5, marginBottom: 4 };
const small = { padding: "4px 10px", fontSize: 12.5 };
const badge = (bg, fg) => ({ display: "inline-block", font: "600 11px/1 var(--sans)", padding: "4px 8px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" });
const ALL_COURSE_NAMES = [...new Set(Object.values(COMMON_COURSES).flat())].sort();
const gradeOptionLabel = (g) => g === "IP" ? "In progress (no grade yet)" : g === "P" ? "P (Pass)" : g;

// Segmented button group: big, thumb-friendly choices instead of a dropdown.
function Choice({ options, value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map(o => {
        const v = typeof o === "object" ? o.value : o;
        const text = typeof o === "object" ? o.label : o;
        const on = String(value) === String(v);
        return (
          <button key={String(v)} type="button" role="radio" aria-checked={on} onClick={() => onChange(v)}
            className="sans" style={{ padding: "7px 12px", fontSize: 13.5, borderRadius: 999,
              background: on ? "var(--navy2)" : "#fff", color: on ? "#fff" : "var(--navy)", borderColor: on ? "var(--navy2)" : "#cfd6e0" }}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

function blankCourse(gradeLevel, schoolYear) {
  return {
    grade_level: gradeLevel, school_year: schoolYear, term: "Full Year", subject_area: "",
    course_title: "", course_level: "Standard", letter_grade: "IP", numeric_grade: "", credits: "1",
    include_on_hs_transcript: defaultIncludeOnHs(gradeLevel), institution: "", college_credit_hours: "",
  };
}

// Add / edit form for one course. In "add" mode it stays open after saving so
// a parent can enter a whole year in a row; the grade level and school year
// carry over and focus jumps back to the course name.
function CourseForm({ initial, scale, mode = "add", onSubmit, onCancel, busy, existing = [], kidGrade }) {
  const [c, setC] = useState(initial);
  const [subjectTouched, setSubjectTouched] = useState(!!initial.subject_area);
  const [creditsTouched, setCreditsTouched] = useState(mode === "edit");
  const [hrsOther, setHrsOther] = useState(!["", "3", "4"].includes(String(initial.college_credit_hours ?? "")));
  const [includeTouched, setIncludeTouched] = useState(mode === "edit");
  const [letterTouched, setLetterTouched] = useState(mode === "edit");
  const [more, setMore] = useState(mode === "edit" && !!(initial.numeric_grade !== "" && initial.numeric_grade != null || initial.institution || initial.term !== "Full Year"));
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState("");
  const titleRef = useRef(null);
  const set = (k, v) => setC(prev => ({ ...prev, [k]: v }));
  const middle = Number(c.grade_level) < 9;
  const otherCredits = !["1", "0.5"].includes(String(Number(c.credits) || c.credits));

  function setTitle(v) {
    setC(prev => {
      const next = { ...prev, course_title: v };
      if (!subjectTouched) next.subject_area = suggestSubject(v) || prev.subject_area;
      if (!creditsTouched) next.credits = String(suggestedCredits(v));
      return next;
    });
    setProblem("");
  }
  function setCollegeHours(v) {
    setC(prev => {
      const next = { ...prev, college_credit_hours: v };
      const hs = hsCreditsForCollegeHours(v);
      if (hs && !creditsTouched) next.credits = String(hs);
      return next;
    });
  }
  function setGradeLevel(v) {
    const g = Number(v);
    setC(prev => ({
      ...prev, grade_level: g,
      school_year: schoolYearForGrade(kidGrade, g),
      include_on_hs_transcript: includeTouched ? prev.include_on_hs_transcript : defaultIncludeOnHs(g),
    }));
  }
  function setNumeric(v) {
    const clean = v.replace(/[^0-9.]/g, "");
    setC(prev => ({ ...prev, numeric_grade: clean, letter_grade: letterTouched || clean === "" ? prev.letter_grade : letterForNumeric(clean, scale) }));
  }

  async function submit(e) {
    e.preventDefault();
    if (!c.course_title.trim()) { setProblem("Enter a course name."); titleRef.current?.focus(); return; }
    const cr = Number(c.credits);
    if (String(c.credits).trim() === "" || !(cr > 0)) { setProblem("Enter the credits (usually 1 for a full year, 0.5 for a semester)."); return; }
    if (cr > MAX_CREDITS) { setProblem(`Credits can't be more than ${MAX_CREDITS} for one course.`); return; }
    const res = await onSubmit({ ...c, subject_area: c.subject_area || "Electives" });
    if (res !== true) { setSaved(""); setProblem(typeof res === "string" ? res : "Couldn't save. Please try again."); return; }
    if (mode === "add") {
      setSaved(`Added ${c.course_title.trim()}. Add the next one, or tap Done.`);
      setC(prev => ({ ...blankCourse(prev.grade_level, prev.school_year), include_on_hs_transcript: prev.include_on_hs_transcript }));
      setSubjectTouched(false); setCreditsTouched(false); setLetterTouched(false);
      setTimeout(() => titleRef.current?.focus(), 0);
    }
  }

  const sugg = mode === "add" ? suggestedCourses(Number(c.grade_level), existing).slice(0, 6) : [];

  return (
    <form onSubmit={submit} style={{ border: "1px solid #cfd6e0", borderRadius: 10, padding: "14px 16px", background: "#f9fbfd" }}>
      {saved && <p className="sans" style={{ fontSize: 13, color: "var(--teal)", margin: "0 0 10px" }}>✓ {saved}</p>}
      {sugg.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div className="sans muted" style={{ fontSize: 12, marginBottom: 5 }}>Common {gradeLabel(c.grade_level).toLowerCase()} courses, tap to fill in:</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {sugg.map(t => (
              <button key={t} type="button" className="sans" onClick={() => { setTitle(t); titleRef.current?.focus(); }}
                style={{ padding: "4px 10px", fontSize: 12.5, borderRadius: 999, borderColor: "#cfd6e0", color: "var(--navy2)" }}>+ {t}</button>
            ))}
          </div>
        </div>
      )}

      <div><label style={fl}>Course name</label>
        <input ref={titleRef} value={c.course_title} onChange={e => setTitle(e.target.value)} list="cc-course-names"
          placeholder="e.g. Algebra I" autoFocus={mode === "add"} autoComplete="off" enterKeyHint="done"
          style={problem && !c.course_title.trim() ? { borderColor: "var(--red)" } : undefined} />
        <datalist id="cc-course-names">{ALL_COURSE_NAMES.map(n => <option key={n} value={n} />)}</datalist>
      </div>

      <div style={{ marginTop: 12 }}><label style={fl}>Final grade</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={c.letter_grade || "IP"} onChange={e => { setLetterTouched(true); set("letter_grade", e.target.value); }} style={{ maxWidth: 230 }} aria-label="Final grade">
            {["IP", ...LETTER_GRADES.filter(g => g !== "IP")].map(g => <option key={g} value={g}>{gradeOptionLabel(g)}</option>)}
          </select>
          <span className="sans muted" style={{ fontSize: 12.5 }}>or score</span>
          <input value={c.numeric_grade ?? ""} onChange={e => setNumeric(e.target.value)} inputMode="decimal" placeholder="0–100" aria-label="Score out of 100" style={{ width: 84 }} />
        </div>
        <p className="finenote" style={{ marginTop: 4 }}>Still taking it? Leave it as In progress and come back when the course ends. Typing a score picks the letter for you.</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginTop: 10 }}>
        <div><label style={fl}>Credits</label>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <Choice label="Credits" value={otherCredits ? "other" : String(Number(c.credits))}
              options={[{ value: "1", label: "1 (full year)" }, { value: "0.5", label: "½ (semester)" }, { value: "other", label: "Other" }]}
              onChange={v => { setCreditsTouched(true); set("credits", v === "other" ? "" : v); }} />
            {otherCredits && <input value={c.credits} onChange={e => { setCreditsTouched(true); set("credits", e.target.value.replace(/[^0-9.]/g, "")); }}
              inputMode="decimal" placeholder="e.g. 0.25" aria-label="Credits" style={{ width: 80 }} autoFocus />}
          </div>
        </div>
        <div><label style={fl}>Level</label>
          <Choice label="Course level" value={c.course_level} onChange={v => {
              set("course_level", v);
              if (v === "Dual Enrollment" && !c.college_credit_hours) setCollegeHours("3");
            }}
            options={[{ value: "Standard", label: "Standard" }, { value: "Honors", label: "Honors" }, { value: "AP", label: "AP" }, { value: "Dual Enrollment", label: "Dual credit" }]} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginTop: 12 }}>
        <div><label style={fl}>Subject {!subjectTouched && c.subject_area ? <span style={{ fontWeight: 400 }}>(filled in for you)</span> : null}</label>
          <select value={c.subject_area || ""} onChange={e => { setSubjectTouched(true); set("subject_area", e.target.value); }}>
            <option value="">Choose…</option>
            {SUBJECT_AREAS.map(x => <option key={x}>{x}</option>)}
          </select></div>
        <div><label style={fl}>Grade level</label>
          <select value={c.grade_level} onChange={e => setGradeLevel(e.target.value)}>
            {GRADE_LEVELS.map(g => <option key={g} value={g}>{gradeLabel(g)}</option>)}
          </select></div>
      </div>

      {c.course_level === "Dual Enrollment" && (
        <div style={{ marginTop: 12, padding: "10px 12px", border: "1px solid #dfe6ef", borderRadius: 8, background: "#fff" }}>
          <div className="sans" style={{ fontSize: 13, fontWeight: 700, color: "var(--navy)", marginBottom: 6 }}>College credit</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
            <div><label style={fl}>College</label>
              <input value={c.institution || ""} onChange={e => set("institution", e.target.value)} placeholder="e.g. NorthWest Arkansas Community College" /></div>
            <div><label style={fl}>College credit hours</label>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <Choice label="College credit hours" value={hrsOther ? "other" : String(c.college_credit_hours ?? "")}
                  options={[{ value: "3", label: "3 hrs" }, { value: "4", label: "4 hrs" }, { value: "other", label: "Other" }]}
                  onChange={v => { setHrsOther(v === "other"); setCollegeHours(v === "other" ? "" : v); }} />
                {hrsOther && <input value={c.college_credit_hours ?? ""} onChange={e => setCollegeHours(e.target.value.replace(/[^0-9.]/g, ""))}
                  inputMode="decimal" placeholder="e.g. 1" aria-label="College credit hours" style={{ width: 70 }} />}
              </div>
            </div>
          </div>
          <p className="finenote" style={{ marginTop: 6 }}>
            We fill in the high school credits for you: 3 college hours = 1 high school credit (the Arkansas rule, and a common standard elsewhere). You can change it above.
          </p>
        </div>
      )}

      {middle && (
        <label className="sans" style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 12, fontSize: 13.5, color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>
          <input type="checkbox" style={{ width: "auto", marginTop: 3 }} checked={!!c.include_on_hs_transcript}
            onChange={e => { setIncludeTouched(true); set("include_on_hs_transcript", e.target.checked); }} />
          <span>Count this for high school credit <span className="muted" style={{ fontWeight: 400 }}>(for high-school-level work like 8th-grade Algebra I; it will show on the official transcript)</span></span>
        </label>
      )}

      <button type="button" className="sans" onClick={() => setMore(m => !m)}
        style={{ marginTop: 10, padding: 0, border: "none", background: "none", color: "var(--navy2)", fontSize: 13, fontWeight: 600 }}>
        {more ? "▾ Fewer details" : "▸ More details (term, school year, where it was taken)"}
      </button>
      {more && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginTop: 8 }}>
          <div><label style={fl}>Term</label>
            <select value={c.term} onChange={e => set("term", e.target.value)}>{TERMS.map(t => <option key={t}>{t}</option>)}</select></div>
          <div><label style={fl}>School year</label>
            <input value={c.school_year || ""} onChange={e => set("school_year", e.target.value)} placeholder="2026–2027" /></div>
          {c.course_level !== "Dual Enrollment" && <div style={{ gridColumn: "1 / -1" }}><label style={fl}>Taken at (college, co-op, online school, or an exam like CLEP)</label>
            <input value={c.institution || ""} onChange={e => set("institution", e.target.value)} placeholder="Leave blank if taught at home" /></div>}
          {!middle && (
            <label className="sans" style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>
              <input type="checkbox" style={{ width: "auto" }} checked={!!c.include_on_hs_transcript}
                onChange={e => { setIncludeTouched(true); set("include_on_hs_transcript", e.target.checked); }} />
              Show on the official transcript
            </label>
          )}
        </div>
      )}

      {problem && <p className="sans" role="alert" style={{ fontSize: 13, color: "var(--red)", margin: "10px 0 0" }}>{problem}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : mode === "add" ? "Add course" : "Save changes"}</button>
        <button type="button" onClick={onCancel}>{mode === "add" ? (saved ? "Done" : "Cancel") : "Cancel"}</button>
      </div>
    </form>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="kid" style={{ display: "block", marginBottom: 0, padding: "12px 14px" }}>
      <div className="sans muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase" }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: "var(--navy)", lineHeight: 1.2 }}>{value}</div>
      {sub && <div className="finenote" style={{ marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

// Profile for the form. A student with no saved details gets the weighting
// that fits the family's state and the student's graduating class.
function initialDraft(kid, saved, userState) {
  const d = profileDefaults(kid, saved);
  if (!saved || !saved.weighting_method) d.weighting_method = defaultWeightingMethod(userState, graduationYear(d.graduation_date, kid?.grade));
  return d;
}

export default function TranscriptBuilder({ kids = [], userId, initialProfiles = [], initialCourses = [], initialKidId = "", userState = "" }) {
  const supabase = createClient();
  const router = useRouter();
  const errRef = useRef(null);
  const [kidId, setKidId] = useState(kids.some(k => k.id === initialKidId) ? initialKidId : (kids[0]?.id || ""));
  const [tab, setTab] = useState("courses");
  const [courses, setCourses] = useState(initialCourses);
  const [profiles, setProfiles] = useState(() => Object.fromEntries(initialProfiles.map(p => [p.kid_id, p])));
  const kid = kids.find(k => k.id === kidId);
  const [draft, setDraft] = useState(() => initialDraft(kid, profiles[kidId], userState));
  const [dirty, setDirty] = useState(false);
  const [addingGrade, setAddingGrade] = useState(null);
  const [showMiddle, setShowMiddle] = useState(() => courses.some(c => c.kid_id === kidId && Number(c.grade_level) < 9) || gradeFromKid(kid, 9) < 9);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [pdfErr, setPdfErr] = useState("");

  const scale = useMemo(() => normalizeScale(draft.grading_scale), [draft.grading_scale]);
  // Raw rows for the scale editor so "3." and "3.7" can be typed freely.
  const rawScale = Array.isArray(draft.grading_scale) && draft.grading_scale.length ? draft.grading_scale : scale;
  const weighted = draft.weighted_gpa_enabled !== false;
  const method = draft.weighting_method || "bonus";
  const isArkansas = String(userState || "").toUpperCase() === "AR";
  const gradYear = graduationYear(draft.graduation_date, kid?.grade);
  const kidCourses = useMemo(() => courses.filter(c => c.kid_id === kidId), [courses, kidId]);
  const summary = useMemo(() => summarizeTranscript(kidCourses, { scale, weighted, method, mode: "record" }), [kidCourses, scale, weighted, method]);
  const cum = summary.cumulative;
  const bySubject = useMemo(() => creditsBySubject(kidCourses), [kidCourses]);
  const college = useMemo(() => collegeCreditSummary(kidCourses.filter(isOnHsTranscript)), [kidCourses]);

  // Bring any error into view so it isn't missed off-screen.
  useEffect(() => { if (err) errRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [err]);

  if (kids.length === 0) {
    return (
      <div className="card">
        <h2>Grades &amp; Transcript</h2>
        <p className="sans" style={{ fontSize: 14, color: "#3c4048" }}>
          Add a student first, then come back to record grades for 6th through 12th grade and download an official high school transcript.
        </p>
        <Link href="/dashboard/settings"><button className="primary">+ Add a student</button></Link>
      </div>
    );
  }

  function pickKid(id) {
    if (dirty && !window.confirm("You have unsaved transcript details for this student. Switch anyway?")) return;
    const k = kids.find(x => x.id === id);
    setKidId(id); setDraft(initialDraft(k, profiles[id], userState)); setDirty(false);
    setAddingGrade(null); setEditingId(null); setMsg(""); setErr("");
    setShowMiddle(courses.some(c => c.kid_id === id && Number(c.grade_level) < 9) || gradeFromKid(k, 9) < 9);
  }
  const setP = (k, v) => { setDraft(prev => ({ ...prev, [k]: v })); setDirty(true); };

  function toRow(c) {
    const n = c.numeric_grade === "" || c.numeric_grade === null || c.numeric_grade === undefined ? null : Number(c.numeric_grade);
    return {
      grade_level: Number(c.grade_level),
      school_year: (c.school_year || "").trim() || null,
      term: c.term || "Full Year",
      subject_area: c.subject_area || null,
      course_title: c.course_title.trim(),
      course_level: c.course_level || "Standard",
      letter_grade: c.letter_grade || null,
      numeric_grade: Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null,
      credits: Number(c.credits) || 0,
      include_on_hs_transcript: !!c.include_on_hs_transcript,
      institution: (c.institution || "").trim() || null,
      college_credit_hours: c.course_level === "Dual Enrollment" && Number(c.college_credit_hours) > 0 ? Number(c.college_credit_hours) : null,
    };
  }

  // Plain-language reason for a failed save, for the inline message.
  function friendly(error) {
    const m = String(error?.message || "");
    if (/JWT|auth|session/i.test(m)) return "Your sign-in may have expired. Refresh the page and try again.";
    if (/network|fetch|Failed to fetch/i.test(m)) return "Check your internet connection and try again.";
    if (/check constraint/i.test(m)) return "One of the values isn't allowed. Check the credits and grade.";
    return "Please try again.";
  }
  function saveError(error, lead) { return `${lead} ${friendly(error)}`; }

  async function addCourse(c) {
    setBusy(true); setErr(""); setMsg("");
    const maxSort = kidCourses.reduce((m, x) => Math.max(m, x.sort_order ?? 0), 0);
    const { data, error } = await supabase.from("transcript_courses")
      .insert({ ...toRow(c), user_id: userId, kid_id: kidId, sort_order: maxSort + 1 }).select().single();
    setBusy(false);
    if (error) { console.error("[transcript] add course failed:", error); return saveError(error, "Couldn't save that course."); }
    setCourses(prev => [...prev, data]);
    if (Number(data.grade_level) !== addingGrade) setAddingGrade(Number(data.grade_level));
    router.refresh();
    return true;
  }

  // One-tap grade entry right on the course row (e.g. end of the year).
  async function quickGrade(c, letter) {
    setErr("");
    const prevCourses = courses;
    // A typed score no longer matches a hand-picked letter, so clear it.
    setCourses(prev => prev.map(x => x.id === c.id ? { ...x, letter_grade: letter, numeric_grade: null } : x));
    const { error } = await supabase.from("transcript_courses").update({ letter_grade: letter, numeric_grade: null }).eq("id", c.id);
    if (error) {
      console.error("[transcript] grade update failed:", error);
      setCourses(prevCourses); setErr(`Couldn't save the grade for ${c.course_title}. ${friendly(error)}`);
      return;
    }
    router.refresh();
  }

  async function updateCourse(id, c) {
    setBusy(true); setErr(""); setMsg("");
    const { data, error } = await supabase.from("transcript_courses").update(toRow(c)).eq("id", id).select().single();
    setBusy(false);
    if (error) { console.error("[transcript] update course failed:", error); return saveError(error, "Couldn't save your changes."); }
    setCourses(prev => prev.map(x => x.id === id ? data : x));
    setEditingId(null);
    router.refresh();
    return true;
  }

  async function deleteCourse(c) {
    if (!window.confirm(`Delete "${c.course_title}"? This can't be undone.`)) return;
    setErr(""); setMsg("");
    const { error } = await supabase.from("transcript_courses").delete().eq("id", c.id);
    if (error) { console.error("[transcript] delete course failed:", error); setErr(`Couldn't delete ${c.course_title}. ${friendly(error)}`); return; }
    setCourses(prev => prev.filter(x => x.id !== c.id));
    router.refresh();
  }

  async function saveProfile() {
    setBusy(true); setErr(""); setMsg("");
    const row = {
      user_id: userId, kid_id: kidId,
      student_full_name: draft.student_full_name.trim() || null,
      student_address: (draft.student_address || "").trim() || null,
      student_phone: (draft.student_phone || "").trim() || null,
      student_email: (draft.student_email || "").trim() || null,
      parent_guardian_name: (draft.parent_guardian_name || "").trim() || null,
      transcript_layout: draft.transcript_layout || "grade",
      date_of_birth: draft.date_of_birth || null,
      graduation_date: draft.graduation_date.trim() || null,
      school_name: draft.school_name.trim() || null,
      school_address: draft.school_address.trim() || null,
      school_phone: draft.school_phone.trim() || null,
      school_email: draft.school_email.trim() || null,
      administrator_name: draft.administrator_name.trim() || null,
      grading_scale: normalizeScale(draft.grading_scale),
      weighted_gpa_enabled: draft.weighted_gpa_enabled !== false,
      weighting_method: method,
      test_scores: (draft.test_scores || []).filter(t => (t.test || "").trim() || (t.score || "").trim()).slice(0, MAX_TEST_ROWS),
      notes: draft.notes.trim().slice(0, MAX_NOTES_CHARS) || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from("transcript_profiles").upsert(row, { onConflict: "kid_id" }).select().single();
    setBusy(false);
    if (error) { console.error("[transcript] save details failed:", error); setErr(`Couldn't save student & school info. ${friendly(error)}`); return; }
    setProfiles(prev => ({ ...prev, [kidId]: data }));
    setDirty(false);
    setMsg("Student & school info saved.");
    router.refresh();
  }

  async function download(mode) {
    setPdfBusy(mode); setPdfErr("");
    try {
      if (mode === "transcript" && missing.length) setMsg(`Downloaded. Colleges usually also want the ${listText(missing)}.`);
      const doc = await buildTranscriptPdf({ profile: draft, kid, courses: kidCourses, mode });
      doc.save(transcriptFileName(draft, kid, mode));
    } catch (e) { console.error("[transcript] PDF build failed:", e); setPdfErr("Couldn't build the PDF. Please try again."); }
    setPdfBusy("");
  }

  const setScore = (i, k, v) => setP("test_scores", (draft.test_scores || []).map((t, j) => j === i ? { ...t, [k]: v } : t));
  const setScaleRow = (i, k, v) => setP("grading_scale", rawScale.map((r, j) => j === i ? { ...r, [k]: k === "letter" ? v : v.replace(/[^0-9.]/g, "") } : r));
  const missing = missingCollegeInfo(draft);
  const listText = (xs) => xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0];
  // A clear nudge: colleges expect full student and school contact info.
  const infoCheck = (onDetails) => missing.length > 0 && (
    <div className="sans" style={{ marginTop: 12, padding: "10px 12px", background: "#fdf8ec", border: "1px solid #eddcb0", borderRadius: 8, fontSize: 13.5, color: "#5b4a1e" }}>
      <b>Colleges usually ask for this on a transcript.</b> Still missing: {listText(missing)}.
      {!onDetails && (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="sans" onClick={() => { setTab("details"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
            style={{ padding: "6px 12px", fontSize: 13, borderColor: "#c9a44a", color: "#6b5216", background: "#fff" }}>Add student &amp; school info →</button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className="card">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>Grades &amp; Transcript</h2>
          <span className="spacer" />
          <span style={badge("#eaf4ef", "#1a6b52")}>Free</span>
        </div>
        <p className="sans muted" style={{ fontSize: 14, marginTop: 6 }}>
          Record grades from 6th through 12th grade as you go, then download an official high school transcript any time
          for dual enrollment, scholarships, or college applications.
        </p>

        <div className="row" style={{ alignItems: "flex-end" }}>
          <div><label>Student</label>
            <select value={kidId} onChange={e => pickKid(e.target.value)}>
              {kids.map(k => <option key={k.id} value={k.id}>{kidFullName(k) || "Student"}</option>)}
            </select>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 14 }}>
          <Stat label="Unweighted GPA" value={formatGpa(cum.unweighted)} sub="High school courses" />
          {weighted && <Stat label="Weighted GPA" value={formatGpa(cum.weighted)} sub={weightingMethod(method).short} />}
          <Stat label="Total HS Credits" value={formatCredits(cum.creditsEarned)}
            sub={cum.creditsInProgress > 0 ? `${formatCredits(cum.creditsInProgress)} in progress` : `${summary.hsCourseCount} course${summary.hsCourseCount === 1 ? "" : "s"}`} />
          {(college.total > 0 || college.inProgress > 0) && (
            <Stat label="College Credit Hours" value={String(college.total)} sub={college.inProgress ? `${college.inProgress} in progress` : "Dual/concurrent credit"} />
          )}
        </div>

        {bySubject.length > 0 && (
          <p className="finenote" style={{ marginTop: 8 }}>
            <b>Credits by subject:</b> {bySubject.map(x => `${x.subject} ${formatCredits(x.credits).replace(/0$/, "")}`).join("  ·  ")}
          </p>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          <button className="primary" onClick={() => download("transcript")} disabled={!!pdfBusy}>
            {pdfBusy === "transcript" ? "Building…" : "⬇ Download Official Transcript PDF"}
          </button>
          <button onClick={() => download("record")} disabled={!!pdfBusy}>
            {pdfBusy === "record" ? "Building…" : "⬇ Grades 6–12 Summary PDF"}
          </button>
        </div>
        {infoCheck(false)}
        {msg && <p className="sans" style={{ fontSize: 13, color: "var(--teal)", margin: "10px 0 0" }}>{msg}</p>}
        {pdfErr && <p role="alert" className="sans" style={{ fontSize: 13, color: "var(--red)", margin: "10px 0 0" }}>{pdfErr}</p>}
        {summary.hsCourseCount > 40 && (
          <p className="finenote">This is a long record ({summary.hsCourseCount} high school courses), so the transcript may run onto a second page.</p>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button className={tab === "courses" ? "primary" : ""} onClick={() => setTab("courses")}>Grades &amp; Courses (6–12)</button>
        <button className={tab === "details" ? "primary" : ""} onClick={() => setTab("details")}>Student &amp; school info{dirty ? " •" : ""}{missing.length ? ` (${missing.length} to add)` : ""}</button>
      </div>

      {tab === "courses" && (
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Courses &amp; grades</h2>
            <span className="spacer" />
            <label className="sans" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink)", fontWeight: 500, margin: 0, cursor: "pointer" }}>
              <input type="checkbox" style={{ width: "auto" }} checked={showMiddle} onChange={e => setShowMiddle(e.target.checked)} />
              Show middle school (6th–8th)
            </label>
          </div>
          {err && <p ref={errRef} role="alert" className="sans" style={{ fontSize: 13.5, color: "var(--red)", margin: "10px 0 0", padding: "8px 12px", background: "#fdf2f1", border: "1px solid #efc9c5", borderRadius: 8 }}>{err}</p>}

          {kidCourses.length === 0 && (
            <div className="sans" style={{ marginTop: 12, padding: "12px 14px", background: "#f7f9fc", border: "1px solid var(--line)", borderRadius: 10, fontSize: 13.5 }}>
              <b style={{ color: "var(--navy)" }}>Getting started</b>
              <ol style={{ margin: "6px 0 0", paddingLeft: 20, lineHeight: 1.6 }}>
                <li>Tap <b>+ Add course</b> under a grade. Common courses are one tap away.</li>
                <li>Not finished yet? Leave the grade as <b>In progress</b> and fill it in later.</li>
                <li>Download the transcript any time. GPA and credits update as you go.</li>
              </ol>
            </div>
          )}

          {GRADE_LEVELS.filter(g => g >= 9 || showMiddle).map(g => {
            const list = kidCourses.filter(c => Number(c.grade_level) === g)
              .sort((a, b) => ((a.sort_order ?? 1e9) - (b.sort_order ?? 1e9)) || String(a.created_at || "").localeCompare(String(b.created_at || "")));
            const hsList = list.filter(isOnHsTranscript);
            const t = computeGpa(g >= 9 ? hsList : list, { scale, weighted, method });
            const cumThrough = computeGpa(kidCourses.filter(c => isOnHsTranscript(c) && Number(c.grade_level) <= g), { scale, weighted, method });
            const years = [...new Set(list.map(c => c.school_year).filter(Boolean))];
            const yearLabel = years.length ? years.join(", ") : schoolYearForGrade(kid?.grade, g);
            const ipCount = list.filter(isInProgress).length;
            return (
              <section key={g} style={{ marginTop: 20 }} aria-label={gradeLabel(g)}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", borderBottom: "2px solid var(--navy)", paddingBottom: 4, marginBottom: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{gradeLabel(g)}</h3>
                  <span className="sans muted" style={{ fontSize: 12.5 }}>{yearLabel}</span>
                  <span className="spacer" />
                  {list.length > 0 && (
                    <span className="sans" style={{ fontSize: 12.5, color: "var(--navy2)" }}>
                      {g < 9 ? "GPA" : "Year GPA"} {formatGpa(t.unweighted)}{weighted ? ` (W ${formatGpa(t.weighted)})` : ""} · {formatCredits(t.creditsEarned)} cr
                    </span>
                  )}
                  {hsList.length > 0 && (
                    <span className="sans" style={{ fontSize: 12.5, color: "var(--navy)", fontWeight: 700, flexBasis: "100%", textAlign: "right" }}>
                      Cumulative GPA {formatGpa(cumThrough.unweighted)}{weighted ? ` (W ${formatGpa(cumThrough.weighted)})` : ""} · {formatCredits(cumThrough.creditsEarned)} cr
                    </span>
                  )}
                </div>
                {ipCount > 0 && <p className="finenote" style={{ margin: "0 0 8px" }}>{ipCount} course{ipCount === 1 ? "" : "s"} in progress. Pick the final grade on the right when the course ends.</p>}

                {list.map(c => editingId === c.id ? (
                  <div key={c.id} style={{ marginBottom: 10 }}>
                    <CourseForm key={`edit-${c.id}`} mode="edit" scale={scale} busy={busy} kidGrade={kid?.grade}
                      initial={{ ...c, numeric_grade: c.numeric_grade ?? "", credits: String(c.credits ?? ""), letter_grade: c.letter_grade || "IP", institution: c.institution || "", subject_area: c.subject_area || "", college_credit_hours: c.college_credit_hours ?? "" }}
                      onSubmit={v => updateCourse(c.id, v)} onCancel={() => setEditingId(null)} />
                  </div>
                ) : (
                  <div key={c.id} className="kid" style={{ padding: "10px 12px", marginBottom: 8, flexWrap: "wrap", gap: 10 }}>
                    <button type="button" onClick={() => { setEditingId(c.id); setAddingGrade(null); }} aria-label={`Edit ${c.course_title}`}
                      style={{ flex: 1, minWidth: 170, textAlign: "left", border: "none", background: "none", padding: 0, fontWeight: 400, color: "inherit" }}>
                      <b style={{ fontFamily: "var(--serif)", fontSize: 16.5 }}>{c.course_title}</b>{" "}
                      {isEarlyHsCredit(c) && <span style={badge("#fbf1dc", "#8a6412")}>HS credit</span>}
                      {g >= 9 && !isOnHsTranscript(c) && <span style={badge("#f1f1f1", "#6b7280")}>Not on transcript</span>}
                      <div className="muted sans" style={{ fontSize: 12.5 }}>
                        {[c.subject_area, c.course_level !== "Standard" ? (c.course_level === "Dual Enrollment" ? "Dual credit" : c.course_level) : null,
                          c.term !== "Full Year" ? c.term : null, c.institution ? `at ${c.institution}` : null,
                          collegeHours(c) ? `${collegeHours(c)} college hrs` : null,
                          isInProgress(c) ? `${formatCredits(courseCredits(c))} cr when complete` : `${formatCredits(creditsEarned(c))} cr`].filter(Boolean).join(" · ")}
                      </div>
                    </button>
                    <select value={c.letter_grade || "IP"} onChange={e => quickGrade(c, e.target.value)} aria-label={`Grade for ${c.course_title}`}
                      className="sans" style={{ width: "auto", minWidth: 92, padding: "7px 8px", fontWeight: 700, fontSize: 15,
                        color: isInProgress(c) ? "var(--gold)" : "var(--navy)", borderColor: isInProgress(c) ? "#e8d3a8" : "#ddd6c8" }}>
                      {["IP", ...LETTER_GRADES.filter(x => x !== "IP")].map(x => <option key={x} value={x}>{x === "IP" ? "In progress" : x}</option>)}
                    </select>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="sans" style={small} onClick={() => { setEditingId(c.id); setAddingGrade(null); }}>Edit</button>
                      <button type="button" className="sans" style={{ ...small, color: "var(--red)", borderColor: "#e3b7b3" }} onClick={() => deleteCourse(c)} aria-label={`Delete ${c.course_title}`}>Delete</button>
                    </div>
                  </div>
                ))}

                {addingGrade === g ? (
                  <CourseForm key={`add-${kidId}-${g}`} mode="add" scale={scale} busy={busy} existing={list} kidGrade={kid?.grade}
                    initial={blankCourse(g, schoolYearForGrade(kid?.grade, g))}
                    onSubmit={addCourse} onCancel={() => setAddingGrade(null)} />
                ) : (
                  <button type="button" className="sans" onClick={() => { setAddingGrade(g); setEditingId(null); }}
                    style={{ width: "100%", padding: "10px 12px", border: "1.5px dashed #b9c4d3", background: "#fbfcfe", color: "var(--navy2)", fontSize: 14 }}>
                    + Add {gradeLabel(g).toLowerCase()} course
                  </button>
                )}
              </section>
            );
          })}
          <p className="finenote" style={{ marginTop: 16 }}>
            P (Pass) earns credit but isn't counted in GPA. In-progress courses count once you pick the final grade.
            An F counts in GPA and earns no credit.
          </p>
        </div>
      )}

      {tab === "details" && (
        <div className="card">
          <h2>Student &amp; school info</h2>
          <p className="sans muted" style={{ fontSize: 13.5, marginTop: -4 }}>This prints in the Student Information and School Information boxes at the top of the transcript, and in the signature block.</p>
          {infoCheck(true)}

          <h3 style={{ fontSize: 16, margin: "14px 0 8px" }}>Student</h3>
          <div className="row">
            <div><label>Legal name (as it should appear)</label><input value={draft.student_full_name} onChange={e => setP("student_full_name", e.target.value)} placeholder="First Middle Last" /></div>
            <div><label>Date of birth</label><input type="date" value={draft.date_of_birth || ""} onChange={e => setP("date_of_birth", e.target.value)} /></div>
            <div><label>Graduation date (expected or actual)</label><input value={draft.graduation_date} onChange={e => setP("graduation_date", e.target.value)} placeholder="May 2028" /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ flexBasis: "100%" }}><label>Student address</label><textarea rows={2} value={draft.student_address} onChange={e => setP("student_address", e.target.value)} placeholder={"123 Main St\nSpringdale, AR 72762"} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Student phone</label><input type="tel" value={draft.student_phone} onChange={e => setP("student_phone", e.target.value)} /></div>
            <div><label>Student email</label><input type="email" value={draft.student_email} onChange={e => setP("student_email", e.target.value)} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Parent/guardian</label>
              <input value={draft.parent_guardian_name || ""} onChange={e => setP("parent_guardian_name", e.target.value)} placeholder="Parent's full name" />
              {!draft.parent_guardian_name && draft.administrator_name && (
                <button type="button" className="sans" onClick={() => setP("parent_guardian_name", draft.administrator_name)}
                  style={{ marginTop: 6, padding: "4px 10px", fontSize: 12.5 }}>Same as administrator ({draft.administrator_name})</button>
              )}
            </div>
          </div>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Homeschool</h3>
          <div className="row">
            <div><label>Homeschool name</label><input value={draft.school_name} onChange={e => setP("school_name", e.target.value)} placeholder="Abbott Home Academy" /></div>
            <div><label>Administrator (parent who signs)</label><input value={draft.administrator_name} onChange={e => setP("administrator_name", e.target.value)} placeholder="Parent's full name" /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ flexBasis: "100%" }}><label>School address</label><textarea rows={2} value={draft.school_address} onChange={e => setP("school_address", e.target.value)} placeholder={"123 Main St\nSpringdale, AR 72762"} />
              {!draft.school_address && draft.student_address && (
                <button type="button" className="sans" onClick={() => setP("school_address", draft.student_address)}
                  style={{ marginTop: 6, padding: "4px 10px", fontSize: 12.5 }}>Same as student address</button>
              )}
            </div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>School phone</label><input type="tel" value={draft.school_phone} onChange={e => setP("school_phone", e.target.value)} /></div>
            <div><label>School email</label><input type="email" value={draft.school_email} onChange={e => setP("school_email", e.target.value)} /></div>
          </div>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Transcript layout</h3>
          <div className="sans" style={{ display: "grid", gap: 6, fontSize: 13.5 }}>
            {TRANSCRIPT_LAYOUTS.map(l => (
              <label key={l.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: "var(--ink)", fontWeight: 500, cursor: "pointer", margin: 0 }}>
                <input type="radio" name="tlayout" style={{ width: "auto" }} checked={draft.transcript_layout === l.id} onChange={() => setP("transcript_layout", l.id)} />
                {l.label}
              </label>
            ))}
          </div>
          <p className="finenote">Both fit most four-year transcripts on one page.</p>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Grading</h3>
          <label className="sans" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>
            <input type="checkbox" style={{ width: "auto" }} checked={weighted} onChange={e => setP("weighted_gpa_enabled", e.target.checked)} />
            Show a weighted GPA for Honors, AP, and dual credit courses
          </label>
          {weighted && (
            <div className="sans" style={{ display: "grid", gap: 6, margin: "8px 0 0 24px" }}>
              {WEIGHTING_METHODS.map(m => (
                <label key={m.id} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 13.5, color: "var(--ink)", fontWeight: 500, cursor: "pointer", margin: 0 }}>
                  <input type="radio" name="wmethod" style={{ width: "auto", marginTop: 4 }} checked={method === m.id} onChange={() => setP("weighting_method", m.id)} />
                  <span>{m.label}</span>
                </label>
              ))}
              {isArkansas && (
                <p className="finenote" style={{ margin: "2px 0 0" }}>
                  Arkansas weights AP and dual (concurrent) credit courses on a 5.0 scale for the classes of 2026–2030.
                  Honors courses count on the weighted scale only when the state approves them, so homeschool Honors courses stay on the regular scale (still labeled Honors on the transcript).
                  The class of 2031 and later moves to a 6.0 scale starting in the 2027–28 school year. {gradYear ? `We picked the scale for a ${gradYear} graduate.` : "Add a graduation date and we'll pick the matching scale."} Using
                  the same scale makes your GPA easy to compare.
                </p>
              )}
            </div>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Scale preset</label>
              <select value="" onChange={e => { const p = SCALE_PRESETS.find(x => x.id === e.target.value); if (p) setP("grading_scale", p.scale); }}>
                <option value="">Apply a preset…</option>
                {SCALE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 6, marginTop: 10 }}>
            {rawScale.map((r, i) => (
              <div key={i} className="sans" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                <b style={{ width: 26 }}>{r.letter}</b>
                <span className="muted">from</span>
                <input value={r.min} onChange={e => setScaleRow(i, "min", e.target.value)} inputMode="decimal" style={{ width: 54, padding: "6px 8px" }} aria-label={`${r.letter} minimum score`} />
                <span className="muted">=</span>
                <input value={r.points} onChange={e => setScaleRow(i, "points", e.target.value)} inputMode="decimal" style={{ width: 54, padding: "6px 8px" }} aria-label={`${r.letter} grade points`} />
              </div>
            ))}
          </div>
          <p className="finenote">Minimum score for each letter, then its grade points on a 4.0 scale. The scale prints as a legend on the transcript.</p>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Test scores (optional)</h3>
          {(draft.test_scores || []).map((t, i) => (
            <div key={i} className="row" style={{ marginBottom: 8, alignItems: "flex-end" }}>
              <div><label style={fl}>Test</label>
                <input list="cc-tests" value={t.test || ""} onChange={e => setScore(i, "test", e.target.value)} placeholder="ACT, SAT, CLT" /></div>
              <div><label style={fl}>Score</label><input value={t.score || ""} onChange={e => setScore(i, "score", e.target.value)} placeholder="e.g. 31" /></div>
              <div><label style={fl}>Date</label><input value={t.date || ""} onChange={e => setScore(i, "date", e.target.value)} placeholder="Apr 2028" /></div>
              <div style={{ flex: "0 0 auto", minWidth: 0 }}>
                <button type="button" style={{ ...small, color: "var(--red)", borderColor: "#e3b7b3" }}
                  onClick={() => setP("test_scores", draft.test_scores.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </div>
          ))}
          <datalist id="cc-tests"><option value="ACT" /><option value="SAT" /><option value="CLT" /><option value="PSAT/NMSQT" /><option value="AP Exam" /></datalist>
          {(draft.test_scores || []).length < MAX_TEST_ROWS ? (
            <button type="button" style={small} onClick={() => setP("test_scores", [...(draft.test_scores || []), { test: "", score: "", date: "" }])}>+ Add a test score</button>
          ) : (
            <p className="finenote">Up to {MAX_TEST_ROWS} test scores fit on the transcript. List your best or most recent.</p>
          )}

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Honors, awards &amp; notes (optional)</h3>
          <textarea rows={3} maxLength={MAX_NOTES_CHARS} value={draft.notes} onChange={e => setP("notes", e.target.value.slice(0, MAX_NOTES_CHARS))} placeholder={"One per line, e.g.\nNational Merit Commended Scholar\n120 hours of community service"} />
          <p className="finenote">{(draft.notes || "").length}/{MAX_NOTES_CHARS} characters. Put each honor on its own line; about 8 short lines fit on the one-page transcript.</p>

          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
            <button className="primary" onClick={saveProfile} disabled={busy}>{busy ? "Saving…" : "Save transcript details"}</button>
            {dirty && <span className="finenote" style={{ margin: 0 }}>Unsaved changes. Downloads use what's on screen.</span>}
          </div>
          {err && <p ref={errRef} role="alert" className="sans" style={{ fontSize: 13.5, color: "var(--red)", margin: "10px 0 0", padding: "8px 12px", background: "#fdf2f1", border: "1px solid #efc9c5", borderRadius: 8 }}>{err}</p>}

        </div>
      )}
    </>
  );
}
