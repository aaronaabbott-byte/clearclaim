"use client";
import { useEffect, useState } from "react";

// One-time "what's new" popup. Shows once per browser on the next dashboard
// visit, then remembers it's been seen. To announce something new later, bump
// UPDATE_KEY and everyone sees the popup again.
const UPDATE_KEY = "2026-12-14-transcript-and-syllabus";
const STORAGE_KEY = "cc_update_seen";

export default function UpdateModal() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) !== UPDATE_KEY) setShow(true);
    } catch { /* storage blocked — just don't show */ }
  }, []);

  function dismiss() {
    try { localStorage.setItem(STORAGE_KEY, UPDATE_KEY); } catch { /* ignore */ }
    setShow(false);
  }

  if (!show) return null;

  return (
    <div
      onClick={dismiss}
      style={{
        position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,22,36,.55)",
        display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: "#fff", borderRadius: 16, maxWidth: 440, width: "100%",
          boxShadow: "0 20px 60px rgba(15,22,36,.35)", overflow: "hidden",
          maxHeight: "90vh", display: "flex", flexDirection: "column",
        }}
      >
        <div style={{ background: "#15264b", padding: "16px 22px", color: "#fff", flexShrink: 0 }}>
          <div style={{ fontSize: 12.5, letterSpacing: ".08em", textTransform: "uppercase", opacity: .8 }}>What's new</div>
          <div style={{ fontSize: 19, fontWeight: 700, marginTop: 2 }}>New: transcripts and syllabi</div>
        </div>

        <div style={{ padding: "20px 22px", color: "#1f2a44", fontSize: 14.5, lineHeight: 1.55, overflowY: "auto", flex: 1, minHeight: 0 }}>
          <p style={{ margin: "0 0 14px" }}>
            Two new tools for planning and documenting your homeschool year:
          </p>

          {/* Highlighted feature: Grades & Transcript */}
          <div style={{
            border: "1px solid #dbe6f5", background: "linear-gradient(180deg,#f2f6fb,#fff)",
            borderRadius: 12, padding: "12px 14px", marginBottom: 14,
          }}>
            <div style={{ fontWeight: 700, marginBottom: 3 }}>
              <span style={{ background: "#15264b", color: "#fff", fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 6, letterSpacing: ".04em", marginRight: 7, verticalAlign: "middle" }}>NEW · FREE</span>
              Grades &amp; High School Transcript
            </div>
            Record grades for 6th through 12th grade as you go, with GPA and credits calculated for you, including
            dual credit college hours. Download an <b>official one-page high school transcript</b> any time for
            dual enrollment, scholarships, or college applications. Free for every family, in every state.
            <div style={{ marginTop: 10 }}>
              <a href="/dashboard/transcript" onClick={dismiss}
                style={{ display: "inline-block", background: "#1f4e78", color: "#fff", borderRadius: 8, padding: "7px 14px", fontWeight: 600, fontSize: 13.5, textDecoration: "none" }}>
                Open the grade tracker →
              </a>
            </div>
          </div>

          <ul style={{ margin: 0, paddingLeft: 18, color: "#45506a" }}>
            <li style={{ marginBottom: 7 }}>
              <b>Syllabus Creator.</b> Build a course syllabus with objectives, materials, schedule, and
              assessment, start from an AI draft, and download a clean PDF. A syllabus is strong proof of
              educational use. Find it under <b>Tools &amp; references</b> on your dashboard.
            </li>
            <li>
              <b>Arkansas families:</b> the transcript uses the state's weighted scale for AP and dual credit
              (5.0 for the classes of 2026–2030, 6.0 for the class of 2031 and later). You can change this under
              Student &amp; school info.
            </li>
          </ul>
        </div>

        <div style={{ padding: "14px 22px 18px", display: "flex", justifyContent: "flex-end", flexShrink: 0, borderTop: "1px solid #eef1f7" }}>
          <button
            type="button"
            onClick={dismiss}
            style={{
              background: "#15264b", color: "#fff", border: "none", borderRadius: 10,
              padding: "10px 20px", fontWeight: 600, fontSize: 14, cursor: "pointer",
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
