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
  const { data: kids } = await supabase.from("kids").select("*")
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  const [profRes, courseRes] = await Promise.all([
    supabase.from("transcript_profiles").select("*"),
    supabase.from("transcript_courses").select("*")
      .order("grade_level", { ascending: true })
      .order("sort_order", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
  ]);
  // If the migration hasn't been run yet, show a clear notice instead of a crash.
  const setupNeeded = !!(profRes.error || courseRes.error);

  return (
    <>
      <header>
        <img src="/wordmark-white.png" alt="ClearClaim" height="56" style={{ display: "block" }} />
        <span className="spacer" />
        <Link href="/dashboard"><button style={{ background: "#ffffff1a", color: "#fff", borderColor: "#ffffff40" }}>← Dashboard</button></Link>
      </header>
      <main>
        {setupNeeded ? (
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
            initialKidId={typeof searchParams?.kid === "string" ? searchParams.kid : ""}
          />
        )}
      </main>
    </>
  );
}
