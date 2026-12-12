import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeGpa, gradePoints, creditsEarned, isOnHsTranscript, isEarlyHsCredit, defaultIncludeOnHs,
  summarizeTranscript, letterForNumeric, normalizeScale, currentSchoolYear, profileDefaults,
  formatGpa, WHOLE_LETTER_SCALE, DEFAULT_GRADING_SCALE, transcriptFileName, gradeFromKid,
} from "./transcript.js";

const course = (o) => ({ grade_level: 9, credits: 1, course_level: "Standard", letter_grade: "A", ...o });

test("grade points on the default 4.0 scale", () => {
  assert.equal(gradePoints("A+"), 4);
  assert.equal(gradePoints("a-"), 3.7);
  assert.equal(gradePoints("B"), 3);
  assert.equal(gradePoints("F"), 0);
  assert.equal(gradePoints("P"), null);
  assert.equal(gradePoints("IP"), null);
  assert.equal(gradePoints(""), null);
  assert.equal(gradePoints("A-", WHOLE_LETTER_SCALE), 4);
  assert.equal(gradePoints("C+", WHOLE_LETTER_SCALE), 2);
});

test("P and IP are left out of the GPA denominator", () => {
  const g = computeGpa([
    course({ letter_grade: "A" }),
    course({ letter_grade: "B" }),
    course({ letter_grade: "P" }),
    course({ letter_grade: "IP" }),
  ]);
  assert.equal(g.unweighted, 3.5);
  assert.equal(g.gpaCredits, 2);
});

test("P earns credit, F and IP earn none", () => {
  assert.equal(creditsEarned(course({ letter_grade: "P" })), 1);
  assert.equal(creditsEarned(course({ letter_grade: "F" })), 0);
  assert.equal(creditsEarned(course({ letter_grade: "IP" })), 0);
  assert.equal(creditsEarned(course({ letter_grade: "D-", credits: 0.5 })), 0.5);
  const g = computeGpa([course({ letter_grade: "P" }), course({ letter_grade: "F" }), course({ letter_grade: "IP", credits: 0.5 })]);
  assert.equal(g.creditsEarned, 1);
  assert.equal(g.creditsInProgress, 0.5);
  // F still counts as 0.0 with its credits attempted.
  assert.equal(g.unweighted, 0);
  assert.equal(g.gpaCredits, 1);
});

test("half-credit courses weigh half as much", () => {
  const g = computeGpa([course({ letter_grade: "A", credits: 1 }), course({ letter_grade: "C", credits: 0.5 })]);
  // (4*1 + 2*0.5) / 1.5 = 3.333
  assert.equal(g.unweighted, 3.33);
  assert.equal(g.creditsEarned, 1.5);
});

test("weighted GPA: Honors +0.5, AP and Dual Enrollment +1.0, none on F", () => {
  const g = computeGpa([
    course({ letter_grade: "A", course_level: "Honors" }),
    course({ letter_grade: "B", course_level: "AP" }),
    course({ letter_grade: "B", course_level: "Dual Enrollment" }),
    course({ letter_grade: "F", course_level: "AP" }),
  ]);
  assert.equal(g.unweighted, 2.5);   // (4+3+3+0)/4
  assert.equal(g.weighted, 3.13);    // (4.5+4+4+0)/4 = 3.125
});

test("weighting off returns no weighted GPA", () => {
  const g = computeGpa([course({ course_level: "AP" })], { weighted: false });
  assert.equal(g.unweighted, 4);
  assert.equal(g.weighted, null);
});

test("6–8 courses stay off the transcript unless marked for HS credit", () => {
  assert.equal(defaultIncludeOnHs(8), false);
  assert.equal(defaultIncludeOnHs(9), true);
  assert.equal(isOnHsTranscript({ grade_level: 7 }), false);
  assert.equal(isOnHsTranscript({ grade_level: 10 }), true);
  assert.equal(isOnHsTranscript({ grade_level: 8, include_on_hs_transcript: true }), true);
  assert.equal(isOnHsTranscript({ grade_level: 11, include_on_hs_transcript: false }), false);
  assert.equal(isEarlyHsCredit({ grade_level: 8, include_on_hs_transcript: true }), true);
  assert.equal(isEarlyHsCredit({ grade_level: 9 }), false);

  const courses = [
    course({ grade_level: 7, letter_grade: "C", include_on_hs_transcript: false, course_title: "Pre-Algebra" }),
    course({ grade_level: 8, letter_grade: "A", include_on_hs_transcript: true, course_title: "Algebra I" }),
    course({ grade_level: 9, letter_grade: "B", course_title: "Geometry" }),
  ];
  const t = summarizeTranscript(courses);
  assert.deepEqual(t.groups.map(g => g.grade), [8, 9]);
  assert.equal(t.cumulative.unweighted, 3.5);
  assert.equal(t.cumulative.creditsEarned, 2);

  // The 6–12 record shows every course, but cumulative stays high school only.
  const r = summarizeTranscript(courses, { mode: "record" });
  assert.deepEqual(r.groups.map(g => g.grade), [7, 8, 9]);
  assert.equal(r.cumulative.unweighted, 3.5);
  assert.equal(r.groups[0].totals.unweighted, 2);
});

test("per-grade subtotals and school years", () => {
  const t = summarizeTranscript([
    course({ grade_level: 10, school_year: "2027–2028", letter_grade: "A", credits: 1 }),
    course({ grade_level: 10, school_year: "2027–2028", letter_grade: "B", credits: 0.5 }),
    course({ grade_level: 9, school_year: "2026–2027", letter_grade: "B" }),
  ]);
  assert.equal(t.groups[0].grade, 9);
  assert.deepEqual(t.groups[1].years, ["2027–2028"]);
  assert.equal(t.groups[1].totals.creditsEarned, 1.5);
  assert.equal(t.groups[1].totals.unweighted, 3.67);
});

test("numeric score suggests a letter", () => {
  assert.equal(letterForNumeric(100), "A+");
  assert.equal(letterForNumeric(91), "A-");
  assert.equal(letterForNumeric("85"), "B");
  assert.equal(letterForNumeric(12), "F");
  assert.equal(letterForNumeric(""), "");
});

test("bad saved scales fall back to the default", () => {
  assert.equal(normalizeScale(null), DEFAULT_GRADING_SCALE);
  assert.equal(normalizeScale([]), DEFAULT_GRADING_SCALE);
  const s = normalizeScale([{ letter: "a", min: "90", points: "4" }]);
  assert.deepEqual(s, [{ letter: "A", min: 90, points: 4 }]);
  // A letter the custom scale doesn't define falls back to default points.
  assert.equal(gradePoints("B", s), 3);
});

test("helpers: school year, defaults, names", () => {
  assert.equal(currentSchoolYear(new Date(2026, 11, 12)), "2026–2027");
  assert.equal(currentSchoolYear(new Date(2027, 2, 1)), "2026–2027");
  assert.equal(currentSchoolYear(new Date(2027, 6, 1)), "2027–2028");
  const p = profileDefaults({ first_name: "Carly", last_name: "Abbott" }, { school_name: "Abbott Home Academy", weighted_gpa_enabled: false, grading_scale: null });
  assert.equal(p.student_full_name, "Carly Abbott");
  assert.equal(p.school_name, "Abbott Home Academy");
  assert.equal(p.weighted_gpa_enabled, false);
  assert.equal(p.grading_scale, DEFAULT_GRADING_SCALE);
  assert.equal(formatGpa(null), "N/A");
  assert.equal(formatGpa(3.5), "3.50");
  assert.equal(transcriptFileName({ student_full_name: "Carly J. Abbott" }), "Transcript-Carly-J-Abbott.pdf");
  assert.equal(gradeFromKid({ grade: "10th" }), 10);
  assert.equal(gradeFromKid({ grade: "K" }), 9);
});

import {
  institutionFootnotes, subjectSections, flowColumns, balanceColumns, scaleRanges, levelTag, buildTranscriptPdf,
} from "./transcript.js";

test("institution footnotes: *, **, *** in course order", () => {
  const m = institutionFootnotes([
    course({ grade_level: 12, institution: "NWACC" }),
    course({ grade_level: 11, institution: "CLEP" }),
    course({ grade_level: 12, institution: "NWACC" }),
    course({ grade_level: 10 }),
  ]);
  assert.deepEqual([...m.entries()], [["CLEP", "*"], ["NWACC", "**"]]);
});

test("level tags and whole-letter scale ranges", () => {
  assert.equal(levelTag("Honors"), "H");
  assert.equal(levelTag("Dual Enrollment"), "DE");
  assert.equal(levelTag("Standard"), "");
  assert.deepEqual(scaleRanges(), ["A 90–100", "B 80–89", "C 70–79", "D 60–69", "F 0–59"]);
});

test("subject sections follow the standard order; unknown subjects go to Electives", () => {
  const secs = subjectSections([
    course({ subject_area: "Science", course_title: "Bio" }),
    course({ subject_area: "English", course_title: "Eng 9" }),
    course({ subject_area: "Underwater Basketry", course_title: "Odd" }),
  ]);
  assert.deepEqual(secs.map(s => s.subject), ["English", "Science", "Electives"]);
});

test("column flow keeps sections whole and balances two columns", () => {
  const sec = (n, k) => ({ heading: n, courses: Array.from({ length: k }, (_, i) => course({ course_title: `${n}${i}` })) });
  const secs = [sec("A", 5), sec("B", 5), sec("C", 4), sec("D", 4)];
  const { columns, rows } = balanceColumns(secs, 40);
  assert.equal(columns.length, 2);
  assert.ok(columns.every(c => c.length <= rows));
  // No section is split across columns.
  assert.ok(columns.flat().every(r => r.type !== "head" || !r.label.includes("(cont.)")));
  // A section longer than a column continues under a (cont.) heading.
  const long = flowColumns([sec("Big", 12)], 6, { keepWhole: false });
  assert.ok(long.length >= 3);
  assert.equal(long[1][0].label, "Big (cont.)");
});

test("a typical four-year transcript fits on one page in both layouts", async () => {
  const subjects = ["English", "Math", "Science", "Social Studies", "Foreign Language", "Fine Arts", "Electives"];
  const courses = [];
  for (const g of [9, 10, 11, 12]) subjects.forEach((s, i) => courses.push(course({ grade_level: g, subject_area: s, course_title: `${s} ${g}`, credits: i > 4 ? 0.5 : 1, sort_order: i })));
  const profile = { student_full_name: "Test Student", school_name: "Test Academy", administrator_name: "Parent", notes: "Award one\nAward two", test_scores: [{ test: "ACT", score: "30", date: "2028" }] };
  for (const layout of ["grade", "subject"]) {
    const doc = await buildTranscriptPdf({ profile: { ...profile, transcript_layout: layout }, kid: {}, courses });
    assert.equal(doc.internal.getNumberOfPages(), 1, layout);
  }
});

import { suggestSubject, suggestedCredits, suggestedCourses, schoolYearForGrade, creditsBySubject } from "./transcript.js";

test("subject is guessed from the course name", () => {
  assert.equal(suggestSubject("Algebra II"), "Math");
  assert.equal(suggestSubject("biology with lab"), "Science");
  assert.equal(suggestSubject("Physical Science"), "Science");
  assert.equal(suggestSubject("Physical Education - Basketball"), "PE/Health");
  assert.equal(suggestSubject("Language Arts 7"), "English");
  assert.equal(suggestSubject("Spanish I"), "Foreign Language");
  assert.equal(suggestSubject("Art History"), "Fine Arts");
  assert.equal(suggestSubject("US History II"), "Social Studies");
  assert.equal(suggestSubject("Personal Finance"), "Electives");
  assert.equal(suggestSubject("Underwater Basketry"), null);
  assert.equal(suggestedCredits("Health"), 0.5);
  assert.equal(suggestedCredits("Biology"), 1);
});

test("typical course suggestions skip what's already entered", () => {
  assert.deepEqual(suggestedCourses(12, [{ course_title: "english iv" }]), ["Pre-Calculus", "Personal Finance", "Anatomy & Physiology"]);
});

test("school year for each grade counts from the current grade", () => {
  const now = new Date(2026, 11, 12);
  assert.equal(schoolYearForGrade("10", 9, now), "2025–2026");
  assert.equal(schoolYearForGrade("10th", 12, now), "2028–2029");
  assert.equal(schoolYearForGrade("K", 9, now), "2026–2027");
});

test("credits by subject count earned high school credit only", () => {
  const out = creditsBySubject([
    course({ subject_area: "Math", grade_level: 8, include_on_hs_transcript: true }),
    course({ subject_area: "Math", grade_level: 7, include_on_hs_transcript: false }),
    course({ subject_area: "English", letter_grade: "IP" }),
    course({ subject_area: "Science", credits: 0.5 }),
  ]);
  assert.deepEqual(out, [{ subject: "English", credits: 0 }, { subject: "Math", credits: 1 }, { subject: "Science", credits: 0.5 }]);
});

import { fmtCr, MAX_CREDITS, courseCredits, SUBJECT_AREAS } from "./transcript.js";

// Text jsPDF drew, from the uncompressed PDF source.
const pdfText = (doc) => doc.output();

test("quarter and three-quarter credits keep two decimals", () => {
  assert.equal(fmtCr(0.25), "0.25");
  assert.equal(fmtCr(0.75), "0.75");
  assert.equal(fmtCr(0.5), "0.5");
  assert.equal(fmtCr(0.7), "0.7");
  assert.equal(fmtCr(1), "1.0");
  assert.equal(fmtCr(6.25), "6.25");
  assert.equal(fmtCr(30.5), "30.5");
  const g = computeGpa([course({ credits: 0.25 }), course({ credits: 0.75 })]);
  assert.equal(g.creditsEarned, 1);
});

test("quarter credits print correctly on the transcript PDF", async () => {
  const courses = [course({ course_title: "Speech", credits: 0.25 }), course({ course_title: "Keyboarding", credits: 0.75 })];
  for (const layout of ["grade", "subject"]) {
    const out = pdfText(await buildTranscriptPdf({ profile: { transcript_layout: layout }, kid: {}, courses }));
    assert.ok(out.includes("(.25)") && out.includes("(.75)"), `${layout}: quarter credits shown`);
    assert.ok(!out.includes("(.3)") && !out.includes("(.8)"), `${layout}: no rounded quarter credits`);
  }
});

test("credits must be positive and are capped", () => {
  assert.equal(courseCredits(course({ credits: 0 })), 0);
  assert.equal(courseCredits(course({ credits: -1 })), 0);
  assert.equal(courseCredits(course({ credits: 50 })), MAX_CREDITS);
  assert.equal(courseCredits(course({ credits: "abc" })), 0);
  assert.equal(courseCredits(course({ credits: "0.5" })), 0.5);
});

test("file names drop accents and never come out empty", () => {
  assert.equal(transcriptFileName({ student_full_name: "José Núñez-Peña" }), "Transcript-Jose-Nunez-Pena.pdf");
  assert.equal(transcriptFileName({ student_full_name: "Zoë Brontë" }, null, "record"), "Grades-6-12-Summary-Zoe-Bronte.pdf");
  assert.equal(transcriptFileName({ student_full_name: "!!!" }), "Transcript-Student.pdf");
  assert.equal(transcriptFileName({}, {}), "Transcript-Student.pdf");
});

test("long records flow onto more pages with one signature block", async () => {
  const many = [];
  for (const g of [9, 10, 11, 12]) for (let i = 0; i < 18; i++) many.push(course({ grade_level: g, course_title: `Course ${g}-${i}`, subject_area: SUBJECT_AREAS[i % SUBJECT_AREAS.length], sort_order: i }));
  for (const layout of ["grade", "subject"]) {
    const doc = await buildTranscriptPdf({ profile: { transcript_layout: layout, administrator_name: "Parent" }, kid: {}, courses: many });
    assert.ok(doc.internal.getNumberOfPages() >= 2, `${layout}: multiple pages`);
    const out = pdfText(doc);
    assert.equal(out.split("Signature of School Administrator").length - 1, 1, `${layout}: one signature line`);
    assert.ok(out.includes("Course 12-17"), `${layout}: last course printed`);
  }
  const rec = await buildTranscriptPdf({ profile: {}, kid: {}, courses: many, mode: "record" });
  assert.ok(rec.internal.getNumberOfPages() >= 3);
});

test("very long notes and many test scores still leave a one-page transcript", async () => {
  const subjects = ["English", "Math", "Science", "Social Studies", "Foreign Language", "Fine Arts"];
  const courses = [];
  for (const g of [9, 10, 11, 12]) subjects.forEach((s, i) => courses.push(course({ grade_level: g, subject_area: s, course_title: `${s} ${g}`, sort_order: i })));
  const profile = {
    administrator_name: "Parent",
    notes: Array.from({ length: 40 }, (_, i) => `Honor number ${i + 1} with a fairly long description of the award`).join("\n"),
    test_scores: Array.from({ length: 20 }, (_, i) => ({ test: `Test ${i + 1}`, score: "30", date: "2028" })),
  };
  for (const layout of ["grade", "subject"]) {
    const doc = await buildTranscriptPdf({ profile: { ...profile, transcript_layout: layout }, kid: {}, courses });
    assert.equal(doc.internal.getNumberOfPages(), 1, layout);
    const out = pdfText(doc);
    assert.ok(out.includes("Test 8") && !out.includes("Test 9"), `${layout}: test rows capped at 8`);
  }
});

import {
  weightedPoints, defaultWeightingMethod, graduationYear, hsCreditsForCollegeHours, collegeCreditSummary,
} from "./transcript.js";

test("Arkansas 5.0 and 6.0 weighted scales", () => {
  const ap = (letter) => course({ course_level: "AP", letter_grade: letter });
  assert.equal(weightedPoints(ap("A"), 4, "ar5"), 5);
  assert.equal(weightedPoints(ap("B+"), 3.3, "ar5"), 4);
  assert.equal(weightedPoints(ap("D"), 1, "ar5"), 2);
  assert.equal(weightedPoints(ap("A-"), 3.7, "ar6"), 6);
  assert.equal(weightedPoints(ap("C"), 2, "ar6"), 4);
  assert.equal(weightedPoints(ap("D"), 1, "ar6"), 2);
  assert.equal(weightedPoints(ap("F"), 0, "ar6"), 0);
  assert.equal(weightedPoints(course({ letter_grade: "A" }), 4, "ar6"), 4); // Standard stays 4.0
  // Honors isn't state-approved for weighting in a homeschool, so it stays on the regular scale.
  assert.equal(weightedPoints(course({ course_level: "Honors", letter_grade: "A" }), 4, "ar5"), 4);
  assert.equal(weightedPoints(course({ course_level: "Honors", letter_grade: "B" }), 3, "ar6"), 3);
  assert.equal(weightedPoints(course({ course_level: "Honors", letter_grade: "B" }), 3, "bonus"), 3.5);
  const list = [course({ letter_grade: "A", course_level: "Dual Enrollment" }), course({ letter_grade: "B" })];
  assert.equal(computeGpa(list, { method: "ar5" }).weighted, 4);   // (5 + 3) / 2
  assert.equal(computeGpa(list, { method: "ar6" }).weighted, 4.5); // (6 + 3) / 2
  assert.equal(computeGpa(list, { method: "bonus" }).weighted, 4); // (5 + 3) / 2
  assert.equal(computeGpa(list, { method: "ar6" }).unweighted, 3.5);
});

test("default weighting follows state and graduating class", () => {
  assert.equal(defaultWeightingMethod("TX", 2029), "bonus");
  assert.equal(defaultWeightingMethod("AR", 2028), "ar5");
  assert.equal(defaultWeightingMethod("ar", 2030), "ar5");
  assert.equal(defaultWeightingMethod("AR", 2031), "ar6");
  assert.equal(defaultWeightingMethod("AR", null), "ar5");
  assert.equal(graduationYear("May 2031"), 2031);
  assert.equal(graduationYear("", "8", new Date(2026, 11, 12)), 2031);
  assert.equal(graduationYear("", "12th", new Date(2026, 11, 12)), 2027);
  assert.equal(graduationYear("", "K"), null);
});

test("college hours convert to high school credit (3 hours = 1 credit)", () => {
  assert.equal(hsCreditsForCollegeHours(3), 1);
  assert.equal(hsCreditsForCollegeHours(4), 1);
  assert.equal(hsCreditsForCollegeHours(6), 2);
  assert.equal(hsCreditsForCollegeHours(1), 0.5);
  assert.equal(hsCreditsForCollegeHours(""), null);
  const s = collegeCreditSummary([
    course({ course_level: "Dual Enrollment", institution: "NWACC", college_credit_hours: 3, letter_grade: "A" }),
    course({ course_level: "Dual Enrollment", institution: "NWACC", college_credit_hours: 4, letter_grade: "B" }),
    course({ course_level: "Dual Enrollment", institution: "UA", college_credit_hours: 3, letter_grade: "F" }),
    course({ course_level: "Dual Enrollment", institution: "UA", college_credit_hours: 3, letter_grade: "IP" }),
  ]);
  assert.equal(s.total, 7);
  assert.equal(s.inProgress, 3);
  assert.deepEqual(s.byInstitution, [{ institution: "NWACC", hours: 7 }]);
});

test("transcript shows college hours and the Arkansas scale note", async () => {
  const courses = [
    course({ course_title: "English Comp I", course_level: "Dual Enrollment", institution: "NWACC", college_credit_hours: 3 }),
    course({ course_title: "Biology", course_level: "AP" }),
  ];
  const out = (await buildTranscriptPdf({ profile: { weighting_method: "ar5" }, kid: {}, courses })).output();
  assert.ok(out.includes("NWACC \\(3 college credit hours earned\\)"));
  assert.ok(out.includes("dual/concurrent\\): 3 semester hours"));
  assert.ok(out.includes("Arkansas 5.0 scale"));
});

import { missingCollegeInfo } from "./transcript.js";

test("college info checklist lists what's blank", () => {
  const full = {
    student_full_name: "Khayman Snelson", date_of_birth: "2004-01-04", student_address: "305 S Cypress St, Beebe, AR",
    student_phone: "501", student_email: "k@x.com", parent_guardian_name: "Casey Ann Snelson", school_name: "Snelson Homeschool",
    school_address: "305 S Cypress St", school_phone: "501", school_email: "a@x.com", administrator_name: "Casey Ann Snelson", graduation_date: "May 2022",
  };
  assert.deepEqual(missingCollegeInfo(full), []);
  assert.deepEqual(missingCollegeInfo({ ...full, student_phone: " ", parent_guardian_name: "" }), ["student phone", "parent/guardian"]);
});

test("transcript prints labeled student and school info, with parent/guardian", async () => {
  const profile = {
    student_full_name: "Khayman Ashton Snelson", date_of_birth: "2004-01-04", student_address: "305 S Cypress St.\nBeebe, AR 72012",
    student_phone: "(501) 786-8559", student_email: "khayman@example.com", parent_guardian_name: "Casey Ann Snelson",
    school_name: "Snelson Homeschool", school_address: "305 S Cypress St.\nBeebe, AR 72012", school_phone: "(501) 412-5107",
    school_email: "admin@example.com", administrator_name: "Casey Ann Snelson",
  };
  for (const layout of ["grade", "subject"]) {
    const out = (await buildTranscriptPdf({ profile: { ...profile, transcript_layout: layout }, kid: {}, courses: [course({})] })).output();
    for (const t of ["FULL NAME:", "PARENT/GUARDIAN:", "DATE OF BIRTH:", "ADMINISTRATOR:", "CERTIFICATION", "official only when signed", "Casey Ann Snelson", "01/04/2004", "305 S Cypress St., Beebe, AR 72012", "admin@example.com", "\\(501\\) 786-8559"]) {
      assert.ok(out.includes(t), `${layout}: ${t}`);
    }
  }
});
