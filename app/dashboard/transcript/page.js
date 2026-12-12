import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import TranscriptBuilder from "./builder";

export const dynamic = "force-dynamic";

// Grade Tracker (6–12) + High School Transcript. Free for every signed-in
// user in every state: there is deliberately no plan/entitlement check here.
export default async function TranscriptPage({ searchParams }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // select("*") so this works whether or not kids.last_name exists.
  const kidsRes = await supabase.from("kids").select("*")
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  // The family's state picks a sensible default weighting (Arkansas 5.0/6.0).
  const { data: userProfile } = await supabase.from("profiles").select("state").eq("user_id", user.id).maybeSingle();

  const [profRes, courseRes] = await Promise.all([
    supabase.from("transcript_profiles").select("*"),
    supabase.from("transcript_courses").select("*")
      .order("grade_level", { ascending: true })
      .order("sort_order", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
  ]);

  // Only a missing table means "migration not run yet". Anything else is a
  // real error: log it and ask the parent to refresh instead of hiding it.
  const missingTable = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));
  const errors = [["kids", kidsRes.error], ["transcript_profiles", profRes.error], ["transcript_courses", courseRes.error]].filter(([, e]) => e);
  const setupNeeded = errors.length > 0 && errors.every(([name, e]) => name !== "kids" && missingTable(e));
  const loadFailed = errors.length > 0 && !setupNeeded;
  for (const [name, e] of errors) {
    if (!missingTable(e) || name === "kids") console.error(`[transcript] failed to load ${name}:`, e);
  }
  const kids = kidsRes.data;

  // The transcript tool is moving to its own site. Until then it's hidden from
  // ClearClaim; only families who already started a transcript can reach it,
  // so they can finish and download.
  const hasTranscriptData = (profRes.data || []).length > 0 || (courseRes.data || []).length > 0;
  if (!loadFailed && !setupNeeded && !hasTranscriptData) redirect("/dashboard");

  return (
    <>
      <header>
        <img src="/wordmark-white.png" alt="ClearClaim" height="56" style={{ display: "block" }} />
        <span className="spacer" />
        <Link href="/dashboard"><button style={{ background: "#ffffff1a", color: "#fff", borderColor: "#ffffff40" }}>← Dashboard</button></Link>
      </header>
      <main>
        {loadFailed ? (
          <div className="card">
            <h2>Grades &amp; Transcript</h2>
            <p className="sans" style={{ fontSize: 14, color: "#3c4048" }}>
              We couldn't load your grades just now. Please refresh the page. If it keeps happening, let us know from the dashboard.
            </p>
          </div>
        ) : setupNeeded ? (
          <div className="card">
            <h2>Grades &amp; Transcript</h2>
            <p className="sans" style={{ fontSize: 14, color: "#3c4048" }}>
              The grade tracker isn't switched on yet. Please check back shortly.
            </p>
            <p className="finenote">Admin: run supabase/transcript-migration.sql in the Supabase SQL editor.</p>
          </div>
        ) : (
          <TranscriptBuilder
            kids={kids || []}
            userId={user.id}
            initialProfiles={profRes.data || []}
            initialCourses={courseRes.data || []}
            userState={userProfile?.state || ""}
            initialKidId={typeof searchParams?.kid === "string" ? searchParams.kid : ""}
          />
        )}
      </main>
    </>
  );
}
