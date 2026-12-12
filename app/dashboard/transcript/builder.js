"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  GRADE_LEVELS, TERMS, SUBJECT_AREAS, COURSE_LEVELS, LETTER_GRADES, SCALE_PRESETS,
  currentSchoolYear, gradeLabel, gradeFromKid, defaultIncludeOnHs, isOnHsTranscript, isEarlyHsCredit,
  letterForNumeric, normalizeScale, profileDefaults, summarizeTranscript, computeGpa, formatGpa,
  formatCredits, creditsEarned, isInProgress, courseCredits, kidFullName, buildTranscriptPdf, transcriptFileName,
  TRANSCRIPT_LAYOUTS,
} from "@/lib/transcript";

const fl = { fontSize: 11.5, marginBottom: 4 };
const small = { padding: "4px 10px", fontSize: 12.5 };
const badge = (bg, fg) => ({ display: "inline-block", font: "600 11px/1 var(--sans)", padding: "4px 8px", borderRadius: 999, background: bg, color: fg, whiteSpace: "nowrap" });

function blankCourse(kid, gradeLevel) {
  const g = gradeLevel ?? gradeFromKid(kid);
  return {
    grade_level: g, school_year: currentSchoolYear(), term: "Full Year", subject_area: "English",
    course_title: "", course_level: "Standard", letter_grade: "", numeric_grade: "", credits: "1.0", institution: "",
    include_on_hs_transcript: defaultIncludeOnHs(g),
  };
}

// Add / edit form for one course.
function CourseForm({ initial, scale, submitLabel, onSubmit, onCancel, busy }) {
  const [c, setC] = useState(initial);
  const [includeTouched, setIncludeTouched] = useState(!!initial.id);
  const [letterTouched, setLetterTouched] = useState(!!initial.letter_grade);
  const set = (k, v) => setC(prev => ({ ...prev, [k]: v }));

  function setGrade(v) {
    const g = Number(v);
    setC(prev => ({ ...prev, grade_level: g, include_on_hs_transcript: includeTouched ? prev.include_on_hs_transcript : defaultIncludeOnHs(g) }));
  }
  function setNumeric(v) {
    const clean = v.replace(/[^0-9.]/g, "");
    setC(prev => ({ ...prev, numeric_grade: clean, letter_grade: letterTouched || clean === "" ? prev.letter_grade : letterForNumeric(clean, scale) }));
  }
  const canSave = c.course_title.trim() && Number(c.credits) >= 0 && !busy;

  return (
    <form onSubmit={e => { e.preventDefault(); if (canSave) onSubmit(c); }}
      style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", background: "#fcfcfb" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <div style={{ gridColumn: "1 / -1" }}><label style={fl}>Course title</label>
          <input value={c.course_title} onChange={e => set("course_title", e.target.value)} placeholder="e.g. Algebra I, English II, Biology with Lab" autoFocus={!initial.id} /></div>
        <div><label style={fl}>Grade level</label>
          <select value={c.grade_level} onChange={e => setGrade(e.target.value)}>
            {GRADE_LEVELS.map(g => <option key={g} value={g}>{gradeLabel(g)}</option>)}
          </select></div>
        <div><label style={fl}>School year</label>
          <input value={c.school_year || ""} onChange={e => set("school_year", e.target.value)} placeholder="2026–2027" /></div>
        <div><label style={fl}>Term</label>
          <select value={c.term} onChange={e => set("term", e.target.value)}>{TERMS.map(t => <option key={t}>{t}</option>)}</select></div>
        <div><label style={fl}>Subject area</label>
          <select value={c.subject_area || ""} onChange={e => set("subject_area", e.target.value)}>{SUBJECT_AREAS.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label style={fl}>Level</label>
          <select value={c.course_level} onChange={e => set("course_level", e.target.value)}>{COURSE_LEVELS.map(s => <option key={s}>{s}</option>)}</select></div>
        <div><label style={fl}>Score (optional, 0–100)</label>
          <input value={c.numeric_grade ?? ""} onChange={e => setNumeric(e.target.value)} inputMode="decimal" placeholder="e.g. 94" /></div>
        <div><label style={fl}>Letter grade</label>
          <select value={c.letter_grade || ""} onChange={e => { setLetterTouched(true); set("letter_grade", e.target.value); }}>
            <option value="">Choose…</option>
            {LETTER_GRADES.map(g => <option key={g} value={g}>{g === "P" ? "P (Pass)" : g === "IP" ? "IP (In Progress)" : g}</option>)}
          </select></div>
        <div><label style={fl}>Credits</label>
          <input value={c.credits} onChange={e => set("credits", e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="1.0" /></div>
        <div style={{ gridColumn: "1 / -1" }}><label style={fl}>Taken at (optional: college, co-op, or exam like CLEP)</label>
          <input value={c.institution || ""} onChange={e => set("institution", e.target.value)} placeholder={c.course_level === "Dual Enrollment" ? "e.g. NorthWest Arkansas Community College" : "Leave blank if taught at home"} />
          <p className="finenote" style={{ marginTop: 3 }}>Shows as a footnote (*) on the transcript.</p></div>
      </div>
      <label className="sans" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13, color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>
        <input type="checkbox" style={{ width: "auto" }} checked={!!c.include_on_hs_transcript}
          onChange={e => { setIncludeTouched(true); set("include_on_hs_transcript", e.target.checked); }} />
        Counts for high school credit (shows on the official transcript)
      </label>
      {c.grade_level < 9 && <p className="finenote" style={{ marginTop: 2 }}>Check this for a middle school course taken for high school credit, like 8th-grade Algebra I.</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="submit" className="primary" disabled={!canSave}>{busy ? "Saving…" : submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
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

export default function TranscriptBuilder({ kids = [], userId, initialProfiles = [], initialCourses = [], initialKidId = "" }) {
  const supabase = createClient();
  const [kidId, setKidId] = useState(kids.some(k => k.id === initialKidId) ? initialKidId : (kids[0]?.id || ""));
  const [tab, setTab] = useState("courses");
  const [courses, setCourses] = useState(initialCourses);
  const [profiles, setProfiles] = useState(() => Object.fromEntries(initialProfiles.map(p => [p.kid_id, p])));
  const kid = kids.find(k => k.id === kidId);
  const [draft, setDraft] = useState(() => profileDefaults(kid, profiles[kidId]));
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const scale = normalizeScale(draft.grading_scale);
  const weighted = draft.weighted_gpa_enabled !== false;
  const kidCourses = useMemo(() => courses.filter(c => c.kid_id === kidId), [courses, kidId]);
  const summary = useMemo(() => summarizeTranscript(kidCourses, { scale, weighted, mode: "record" }), [kidCourses, scale, weighted]);
  const cum = summary.cumulative;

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
    setKidId(id); setDraft(profileDefaults(k, profiles[id])); setDirty(false);
    setAdding(false); setEditingId(null); setMsg(""); setErr("");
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
    };
  }

  async function addCourse(c) {
    setBusy(true); setErr(""); setMsg("");
    const maxSort = kidCourses.reduce((m, x) => Math.max(m, x.sort_order ?? 0), 0);
    const { data, error } = await supabase.from("transcript_courses")
      .insert({ ...toRow(c), user_id: userId, kid_id: kidId, sort_order: maxSort + 1 }).select().single();
    setBusy(false);
    if (error) { setErr("Couldn't save that course. Please try again."); return; }
    setCourses(prev => [...prev, data]);
    setAdding(false);
    setMsg(`Added ${data.course_title}.`);
  }

  async function updateCourse(id, c) {
    setBusy(true); setErr(""); setMsg("");
    const { data, error } = await supabase.from("transcript_courses").update(toRow(c)).eq("id", id).select().single();
    setBusy(false);
    if (error) { setErr("Couldn't save your changes. Please try again."); return; }
    setCourses(prev => prev.map(x => x.id === id ? data : x));
    setEditingId(null);
  }

  async function deleteCourse(c) {
    if (!window.confirm(`Delete "${c.course_title}"? This can't be undone.`)) return;
    setErr(""); setMsg("");
    const { error } = await supabase.from("transcript_courses").delete().eq("id", c.id);
    if (error) { setErr("Couldn't delete that course. Please try again."); return; }
    setCourses(prev => prev.filter(x => x.id !== c.id));
  }

  async function saveProfile() {
    setBusy(true); setErr(""); setMsg("");
    const row = {
      user_id: userId, kid_id: kidId,
      student_full_name: draft.student_full_name.trim() || null,
      student_address: (draft.student_address || "").trim() || null,
      student_phone: (draft.student_phone || "").trim() || null,
      student_email: (draft.student_email || "").trim() || null,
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
      test_scores: (draft.test_scores || []).filter(t => (t.test || "").trim() || (t.score || "").trim()),
      notes: draft.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from("transcript_profiles").upsert(row, { onConflict: "kid_id" }).select().single();
    setBusy(false);
    if (error) { setErr("Couldn't save transcript details. Please try again."); return; }
    setProfiles(prev => ({ ...prev, [kidId]: data }));
    setDirty(false);
    setMsg("Transcript details saved.");
  }

  async function download(mode) {
    setPdfBusy(mode); setErr("");
    try {
      const doc = await buildTranscriptPdf({ profile: draft, kid, courses: kidCourses, mode });
      doc.save(transcriptFileName(draft, kid, mode));
    } catch (e) { setErr("Couldn't build the PDF. Please try again."); }
    setPdfBusy("");
  }

  const setScore = (i, k, v) => setP("test_scores", (draft.test_scores || []).map((t, j) => j === i ? { ...t, [k]: v } : t));
  const setScaleRow = (i, k, v) => setP("grading_scale", scale.map((r, j) => j === i ? { ...r, [k]: k === "letter" ? v : v.replace(/[^0-9.]/g, "") } : r));
  const missing = [!draft.student_full_name && "student's legal name", !draft.school_name && "homeschool name", !draft.administrator_name && "administrator name"].filter(Boolean);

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
          {weighted && <Stat label="Weighted GPA" value={formatGpa(cum.weighted)} sub="Honors +0.5, AP/DE +1.0" />}
          <Stat label="Total HS Credits" value={formatCredits(cum.creditsEarned)}
            sub={cum.creditsInProgress > 0 ? `${formatCredits(cum.creditsInProgress)} in progress` : `${summary.hsCourseCount} course${summary.hsCourseCount === 1 ? "" : "s"}`} />
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          <button className="primary" onClick={() => download("transcript")} disabled={!!pdfBusy}>
            {pdfBusy === "transcript" ? "Building…" : "⬇ Download Official Transcript PDF"}
          </button>
          <button onClick={() => download("record")} disabled={!!pdfBusy}>
            {pdfBusy === "record" ? "Building…" : "⬇ Grades 6–12 Summary PDF"}
          </button>
        </div>
        {missing.length > 0 && (
          <p className="finenote">Before you send it: add the {missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : missing[0]} under <a href="#" onClick={e => { e.preventDefault(); setTab("details"); }}>Transcript details</a>.</p>
        )}
        {msg && <p className="sans" style={{ fontSize: 13, color: "var(--teal)", margin: "10px 0 0" }}>{msg}</p>}
        {err && <p className="sans" style={{ fontSize: 13, color: "var(--red)", margin: "10px 0 0" }}>{err}</p>}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button className={tab === "courses" ? "primary" : ""} onClick={() => setTab("courses")}>Grades &amp; Courses (6–12)</button>
        <button className={tab === "details" ? "primary" : ""} onClick={() => setTab("details")}>Transcript details{dirty ? " •" : ""}</button>
      </div>

      {tab === "courses" && (
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Courses</h2>
            <span className="spacer" />
            {!adding && <button className="primary" onClick={() => { setAdding(true); setEditingId(null); }}>+ Add course</button>}
          </div>

          {adding && (
            <div style={{ marginTop: 12 }}>
              <CourseForm key={`add-${kidId}`} initial={blankCourse(kid)} scale={scale} submitLabel="Add course" busy={busy}
                onSubmit={addCourse} onCancel={() => setAdding(false)} />
            </div>
          )}

          {summary.groups.length === 0 && !adding && (
            <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
              No courses yet. Add each course with its grade and credits. 9th–12th grade courses go on the transcript
              automatically; middle school courses can be marked for high school credit.
            </p>
          )}

          {summary.groups.map(g => {
            const hsList = g.courses.filter(isOnHsTranscript);
            const hsTotals = computeGpa(hsList, { scale, weighted });
            const t = g.grade >= 9 ? hsTotals : g.totals;
            const cumThrough = computeGpa(kidCourses.filter(c => isOnHsTranscript(c) && Number(c.grade_level) <= g.grade), { scale, weighted });
            return (
              <div key={g.grade} style={{ marginTop: 18 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", borderBottom: "2px solid var(--navy)", paddingBottom: 4, marginBottom: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 18 }}>{g.label}</h3>
                  {g.years.length > 0 && <span className="sans muted" style={{ fontSize: 12.5 }}>{g.years.join(", ")}</span>}
                  <span className="spacer" />
                  <span className="sans" style={{ fontSize: 12.5, color: "var(--navy2)" }}>
                    Year GPA {formatGpa(t.unweighted)}{weighted ? ` (W ${formatGpa(t.weighted)})` : ""} · {formatCredits(t.creditsEarned)} cr
                  </span>
                  {hsList.length > 0 && (
                    <span className="sans" style={{ fontSize: 12.5, color: "var(--navy)", fontWeight: 700, flexBasis: "100%", textAlign: "right" }}>
                      Cumulative GPA {formatGpa(cumThrough.unweighted)}{weighted ? ` (W ${formatGpa(cumThrough.weighted)})` : ""} · {formatCredits(cumThrough.creditsEarned)} cr
                    </span>
                  )}
                </div>
                {g.courses.map(c => editingId === c.id ? (
                  <div key={c.id} style={{ marginBottom: 10 }}>
                    <CourseForm key={`edit-${c.id}`} initial={{ ...c, numeric_grade: c.numeric_grade ?? "", credits: String(c.credits ?? "") }} scale={scale}
                      submitLabel="Save changes" busy={busy} onSubmit={v => updateCourse(c.id, v)} onCancel={() => setEditingId(null)} />
                  </div>
                ) : (
                  <div key={c.id} className="kid" style={{ padding: "10px 14px", marginBottom: 8, flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <b>{c.course_title}</b>{" "}
                      {isEarlyHsCredit(c) && <span style={badge("#fbf1dc", "#8a6412")}>HS credit</span>}
                      {g.grade >= 9 && !isOnHsTranscript(c) && <span style={badge("#f1f1f1", "#6b7280")}>Not on transcript</span>}
                      <div className="muted sans" style={{ fontSize: 12.5 }}>
                        {[c.subject_area, c.course_level !== "Standard" ? c.course_level : null, c.term, c.school_year, c.institution ? `at ${c.institution}` : null].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="sans" style={{ textAlign: "right", minWidth: 80 }}>
                      <div style={{ fontWeight: 700, fontSize: 16, color: "var(--navy)" }}>
                        {c.letter_grade || "No grade"}{c.numeric_grade !== null && c.numeric_grade !== undefined && c.numeric_grade !== "" ? <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}> ({Math.round(c.numeric_grade)})</span> : null}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {isInProgress(c) ? `${formatCredits(courseCredits(c))} cr in progress` : `${formatCredits(creditsEarned(c))} cr`}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="sans" style={small} onClick={() => { setEditingId(c.id); setAdding(false); }}>Edit</button>
                      <button type="button" className="sans" style={{ ...small, color: "var(--red)", borderColor: "#e3b7b3" }} onClick={() => deleteCourse(c)}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
          <p className="finenote" style={{ marginTop: 14 }}>
            P (Pass) earns credit but isn't counted in GPA. IP (In Progress) earns credit once you enter the final grade.
            An F counts in GPA and earns no credit.
          </p>
        </div>
      )}

      {tab === "details" && (
        <div className="card">
          <h2>Transcript details</h2>
          <p className="sans muted" style={{ fontSize: 13.5, marginTop: -4 }}>These print on the transcript header and signature block.</p>

          <h3 style={{ fontSize: 16, margin: "14px 0 8px" }}>Student</h3>
          <div className="row">
            <div><label>Legal name (as it should appear)</label><input value={draft.student_full_name} onChange={e => setP("student_full_name", e.target.value)} placeholder="First Middle Last" /></div>
            <div><label>Date of birth (optional)</label><input type="date" value={draft.date_of_birth || ""} onChange={e => setP("date_of_birth", e.target.value)} /></div>
            <div><label>Graduation date (expected or actual)</label><input value={draft.graduation_date} onChange={e => setP("graduation_date", e.target.value)} placeholder="May 2028" /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ flexBasis: "100%" }}><label>Student address (optional)</label><textarea rows={2} value={draft.student_address} onChange={e => setP("student_address", e.target.value)} placeholder={"123 Main St\nSpringdale, AR 72762"} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Student phone (optional)</label><input value={draft.student_phone} onChange={e => setP("student_phone", e.target.value)} /></div>
            <div><label>Student email (optional)</label><input type="email" value={draft.student_email} onChange={e => setP("student_email", e.target.value)} /></div>
          </div>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Homeschool</h3>
          <div className="row">
            <div><label>Homeschool name</label><input value={draft.school_name} onChange={e => setP("school_name", e.target.value)} placeholder="Abbott Home Academy" /></div>
            <div><label>Administrator (parent who signs)</label><input value={draft.administrator_name} onChange={e => setP("administrator_name", e.target.value)} placeholder="Parent's full name" /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ flexBasis: "100%" }}><label>Address (optional)</label><textarea rows={2} value={draft.school_address} onChange={e => setP("school_address", e.target.value)} placeholder={"123 Main St\nSpringdale, AR 72762"} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Phone (optional)</label><input value={draft.school_phone} onChange={e => setP("school_phone", e.target.value)} /></div>
            <div><label>Email (optional)</label><input type="email" value={draft.school_email} onChange={e => setP("school_email", e.target.value)} /></div>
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
            Show a weighted GPA (+0.5 Honors, +1.0 AP and Dual Enrollment)
          </label>
          <div className="row" style={{ marginTop: 10 }}>
            <div><label>Scale preset</label>
              <select value="" onChange={e => { const p = SCALE_PRESETS.find(x => x.id === e.target.value); if (p) setP("grading_scale", p.scale); }}>
                <option value="">Apply a preset…</option>
                {SCALE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 6, marginTop: 10 }}>
            {scale.map((r, i) => (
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
          <button type="button" style={small} onClick={() => setP("test_scores", [...(draft.test_scores || []), { test: "", score: "", date: "" }])}>+ Add a test score</button>

          <h3 style={{ fontSize: 16, margin: "18px 0 8px" }}>Honors, awards &amp; notes (optional)</h3>
          <textarea rows={3} value={draft.notes} onChange={e => setP("notes", e.target.value)} placeholder="Awards, honors, service hours, or other notes for admissions" />

          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
            <button className="primary" onClick={saveProfile} disabled={busy}>{busy ? "Saving…" : "Save transcript details"}</button>
            {dirty && <span className="finenote" style={{ margin: 0 }}>Unsaved changes. Downloads use what's on screen.</span>}
          </div>
        </div>
      )}
    </>
  );
}
