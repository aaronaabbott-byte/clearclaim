import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SETTINGS, categoryCap, efaBudgetYear, inBudgetYear, annualCaps, capContribution, sumCapEntries } from "@/lib/rules";
import { utCaps, utCategoryCapKey } from "@/lib/states/ut-rules";
import { isAdmin } from "@/lib/admin";
import { getProfile } from "@/lib/profile";
import { schoolYearLabel } from "@/lib/compliance";
import ComplianceTracker from "./compliance";
import CocurricularGuide from "./cocurricular";
import ExtracurricularGuide from "./extracurricular";
import Collapsible from "./collapsible";
import Onboarding from "./onboarding";
import { Bar, KidForm } from "./students";
import ClaimOutcome from "./claim-outcome";
import PreapprovalStatus from "./preapproval-status";
import UpgradeBanner from "./upgrade-banner";
import DemoReset from "./demo-reset";
import CapLogger from "./cap-logger";

const DEMO_EMAIL = "demo@clearclaimapp.com";

export default async function Dashboard() {
  const supabase = createClient();
  const { user, profile, plan, stateConfig } = await getProfile();
  const feat = stateConfig?.features || {};
  const showCaps = !!(feat.techCap || feat.percentCaps);
  const isFree = !plan?.family && !plan?.provider;
  const isDemo = (user?.email || "").toLowerCase() === DEMO_EMAIL;
  if (!user) redirect("/login");
  // Provider-only accounts land in the provider view.
  if (profile?.is_provider && !profile?.is_parent) redirect("/provider");
  const isProvider = !!profile?.is_provider;
  const { data: kids } = await supabase.from("kids").select("*")
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  const hasKids = kids && kids.length > 0;
  const { data: claims } = await supabase.from("claims").select("*").order("created_at", { ascending: false });
  const { data: capEntries } = await supabase.from("cap_entries").select("*");
  const { data: allSyllabi } = await supabase.from("syllabi").select("id,kid_id,title,subject,term,branded").order("created_at", { ascending: false });
  const syllabi = (allSyllabi || []).filter(s => !s.branded);
  const { data: preapprovals } = await supabase.from("preapprovals").select("*").order("created_at", { ascending: false });
  const hasHomeschool = (kids || []).some(k => k.setting === "homeschool");
  let complianceDone = {};
  if (hasHomeschool) {
    const { data: comp } = await supabase.from("compliance").select("item_key,done").eq("school_year", schoolYearLabel());
    for (const r of comp || []) complianceDone[r.item_key] = r.done;
  }
  const kidName = (id) => (kids || []).find(k => k.id === id)?.first_name || "—";
  const money = (n) => (n || n === 0) ? `$${Number(n).toFixed(2)}` : "—";
  const settingLabel = (v) => (SETTINGS.find(s => s.value === v) || {}).label || v;
  const STATUS = { ready: ["Ready", "var(--teal)"], draft: ["Draft", "var(--gold)"], submitted: ["Submitted", "var(--navy2)"] };
  const BY = efaBudgetYear();
  const CAP_META = [
    { key: "technology", label: "Technology" },
    { key: "extracurricular", label: "Extracurricular / PE / field trips" },
    { key: "travel", label: "Travel / mileage" },
  ];
  const usedBy = (kidId, capKey) =>
    (claims || [])
      .filter(c => c.kid_id === kidId && (categoryCap(c.category) || {}).key === capKey && inBudgetYear(c, BY))
      .reduce((s, c) => s + capContribution(c), 0)
    + sumCapEntries(capEntries, kidId, capKey, BY);

  // Onboarding gate: no students yet -> focused first-run screen.
  if (!hasKids) {
    return (
      <>
        <Bar email={user.email} settings={false} admin={isAdmin(user.email)} providerView={isProvider} feat={feat} />
        <main>
          <div className="card" style={{ textAlign: "center", padding: "34px 26px" }}>
            <img src="/wordmark.png" alt="ClearClaim" style={{ width: "min(280px,70%)", margin: "0 auto 6px" }} />
            <h2 style={{ marginTop: 6 }}>Let's set up your first student</h2>
            <p className="muted sans" style={{ fontSize: 14, maxWidth: 480, margin: "0 auto 18px" }}>
              Add each child once. We only ask for what's needed to build and justify a claim —
              nothing sensitive, no account or bank numbers. You can edit or add more anytime in Settings.
            </p>
            <div style={{ maxWidth: 620, margin: "0 auto", textAlign: "left" }}><KidForm first showAward={!!feat.perStudentAward} showTier={!!feat.fundingTiers} /></div>
            <p className="finenote" style={{ maxWidth: 560, margin: "18px auto 0" }}>
              One quick note: ClearClaim is an independent helper, not part of ClassWallet, the Arkansas
              Department of Education, or any EFA or ESA program. We help you prepare strong submissions,
              but approval is always the program administrator's decision and reimbursement is not
              guaranteed. Our guidance comes from public program documents that can change, so please
              verify current rules. What you enter stays private to your account and is never sold or
              shared. <Link href="/terms" style={{ color: "var(--navy2)" }}>Read the full terms</Link>.
            </p>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Bar email={user.email} admin={isAdmin(user.email)} providerView={isProvider} feat={feat} />
      <main>
        {isDemo && <DemoReset />}
        {isFree && <UpgradeBanner />}
        {(!claims || claims.length === 0) && <Onboarding hasStudents={hasKids} />}
        {/* Quick actions — a segmented control that jumps to the main tasks. */}
        <div className="sans hide-scrollbar" style={{ overflowX: "auto", marginBottom: 8 }}>
          <div style={{ display: "inline-flex", width: "max-content", border: "1px solid var(--navy)", borderRadius: 5, overflow: "hidden" }}>
            {[
              { label: "Start a claim", href: "/dashboard/claims/new", show: true },
              { label: "Mileage log", href: "/dashboard/mileage", show: stateConfig?.code === "AR" },
              { label: "Check eligibility", href: "/dashboard/eligibility", show: !!feat.coreNonCore },
              { label: "Pre-approvals", href: "/dashboard/preapproval/new", show: !!feat.preapprovalTool },
              { label: "Documents", href: "/dashboard/documents", show: true },
            ].filter(a => a.show).map((a, i, arr) => (
              <Link key={a.href} href={a.href}
                style={{ textDecoration: "none", whiteSpace: "nowrap", fontSize: 13.5, fontWeight: 600, color: "var(--navy)", background: "#fff", padding: "9px 16px", borderRight: i < arr.length - 1 ? "1px solid #d7e2f1" : "none" }}>
                {a.label}
              </Link>
            ))}
          </div>
        </div>
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Students</h2>
            <span className="spacer" />
            <Link href="/dashboard/settings"><button>Manage students</button></Link>
          </div>
          <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
            {kids.map(k => (
              <div className="kid" key={k.id} style={{ alignItems: "center" }}>
                <div style={{ flex: 1 }}>
                  <b>{k.first_name}</b>{k.grade ? ` · grade ${k.grade}` : ""}
                  <div className="muted sans" style={{ fontSize: 13 }}>
                    {settingLabel(k.setting)}{k.school_name ? ` · ${k.school_name}` : ""}
                    {` · ${k.funding_tier === "succeed" ? "Succeed" : "Standard"} funding`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {feat.coreNonCore && (
        <div className="card" style={{ borderColor: "var(--navy2)", background: "linear-gradient(180deg,#f2f6fb,#fff)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Check eligibility first</h2>
            <span className="spacer" />
            <Link href="/dashboard/eligibility"><button className="primary">Check an item</button></Link>
          </div>
          <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
            Before you buy or build a claim, find out if an item is core or non-core. Starting around December,
            non-core purchases are expected to need Department pre-approval before you buy, so checking first can
            save you from paying out of pocket for something that will not be reimbursed.
          </p>
        </div>
        )}

        {feat.preapprovalTool && (
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Pre-approvals</h2>
            <span className="spacer" />
            <Link href="/dashboard/preapproval/new"><button className="primary">+ New request</button></Link>
          </div>
          <p className="muted sans" style={{ fontSize: 13, marginTop: 8 }}>
            Non-core purchases need the Department's approval before you buy, through the online pre-approval portal. We prepare your
            answers to paste in and keep a log here, since the Department provides no tracking. Status is what you enter yourself.
          </p>
          {(preapprovals && preapprovals.length > 0) && (
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              {preapprovals.map(p => (
                <div className="kid" key={p.id} style={{ alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <Link href={`/dashboard/preapproval/${p.id}`} style={{ textDecoration: "none", color: "inherit" }}>
                      <b>{p.description || "Request"}</b>{p.cost ? ` · $${p.cost}` : ""}
                    </Link>
                    <div className="muted sans" style={{ fontSize: 13 }}>{p.students || "—"}{p.submitted_date ? ` · sent ${p.submitted_date}` : ""}</div>
                  </div>
                  <PreapprovalStatus req={p} />
                </div>
              ))}
            </div>
          )}
        </div>
        )}

        {stateConfig?.code === "AR" && (
          <div className="card" style={{ borderLeft: "4px solid var(--navy2)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>🚗 Mileage log</h2>
              <span className="spacer" style={{ flex: 1 }} />
              <Link href="/dashboard/mileage"><button className="primary">Open mileage log</button></Link>
            </div>
            <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
              Track your EFA travel and export an <b>upload-ready PDF or JPEG for ClassWallet</b> — at $0.52/mile. The state's
              Excel sheet (and PDFs of it) fail the uploader with an “imageType” error; this builds the same form in a format
              that uploads cleanly. Already filled out the state's sheet? Import it and we'll pull your trips in.
            </p>
          </div>
        )}

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Receipt vault</h2>
            <span className="spacer" />
            <Link href="/dashboard/receipts"><button className="primary">Open receipts</button></Link>
          </div>
          <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
            File receipts by student as you get them and track what's been claimed. Everything stays sorted, so building
            a claim is just picking from your shoebox instead of hunting for receipts.
          </p>
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Claims</h2>
            <span className="spacer" />
            <Link href="/dashboard/claims/new"><button className="primary">+ Start a claim</button></Link>
          </div>
          {claims && claims.length > 0 && (
            <p className="finenote" style={{ marginTop: 6 }}>Tap a claim to reopen and edit it — add more or re-download the packet. Saved claims stay editable for 30 days.</p>
          )}
          {(!claims || claims.length === 0) ? (
            <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
              No claims yet. Start one to attach the receipt and bank charge, auto-draft the reasoning,
              run the rules check, and download a single PDF packet ready to submit. Saved claims stay here and
              are editable for 30 days, so you can step away and come back to finish.
            </p>
          ) : (
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              {claims.map(c => {
                const [label, color] = STATUS[c.status] || STATUS.draft;
                return (
                  <div className="kid" key={c.id} style={{ alignItems: "center", flexWrap: "wrap" }}>
                    <Link href={`/dashboard/claims/${c.id}`} style={{ flex: 1, minWidth: 180, textDecoration: "none", color: "inherit" }}>
                      <b>{c.vendor || "Claim"}</b> · {money(c.amount)}
                      <div className="muted sans" style={{ fontSize: 13 }}>
                        {kidName(c.kid_id)}{c.date ? ` · ${c.date}` : ""}{c.category ? ` · ${c.category}` : ""}
                      </div>
                    </Link>
                    <span className="sans" style={{ fontSize: 12.5, fontWeight: 700, color }}>{label}</span>
                    <Link href={`/dashboard/claims/${c.id}`}><button className="sans" style={{ fontSize: 12, padding: "4px 10px" }}>Edit</button></Link>
                    <ClaimOutcome claim={c} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Grades &amp; Transcript</h2>
            <span className="sans" style={{ font: "600 11px/1 var(--sans)", padding: "4px 8px", borderRadius: 999, background: "#eaf4ef", color: "#1a6b52" }}>New · Free</span>
            <span className="spacer" />
            <Link href="/dashboard/transcript"><button className="primary">Open grade tracker</button></Link>
          </div>
          <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
            Keep grades for 6th through 12th grade in one place, with GPA and credits calculated as you go.
            Download an official high school transcript any time for dual enrollment, scholarships, or college.
          </p>
        </div>

        <Collapsible title="Tools &amp; references" subtitle="Syllabi, documents, and course/activity checklists">
        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h2 style={{ margin: 0 }}>Syllabi</h2>
            <span className="spacer" />
            <Link href="/dashboard/syllabus/new"><button className="primary">+ Build a syllabus</button></Link>
          </div>
          {(!syllabi || syllabi.length === 0) ? (
            <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
              A course syllabus is the strongest proof of educational use. Build one per course —
              objectives, standards, materials, schedule, and assessment — with an AI draft and a clean PDF.
            </p>
          ) : (
            <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
              {syllabi.map(s => (
                <Link key={s.id} href={`/dashboard/syllabus/${s.id}`} style={{ textDecoration: "none", color: "inherit" }}>
                  <div className="kid" style={{ alignItems: "center" }}>
                    <div style={{ flex: 1 }}>
                      <b>{s.title || s.subject || "Course"}</b>
                      <div className="muted sans" style={{ fontSize: 13 }}>
                        {s.kid_id ? kidName(s.kid_id) : "Reusable template"}{s.subject ? ` · ${s.subject}` : ""}{s.term ? ` · ${s.term}` : ""}
                      </div>
                    </div>
                    <span className="sans" style={{ fontSize: 12.5, color: "var(--navy2)" }}>Open →</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Documents & tools</h2>
            <span className="spacer" />
            <Link href="/dashboard/documents"><button>Document library</button></Link>
            <Link href="/dashboard/devices"><button>Devices & plans</button></Link>
            <Link href="/dashboard/annotate"><button>Annotate an image</button></Link>
            <Link href="/dashboard/redact"><button>Redact a statement</button></Link>
            <Link href="/dashboard/submit-steps"><button>How to submit on {stateConfig?.platform || "your program's portal"}</button></Link>
            {feat.vendorDirectory && <Link href="/dashboard/vendors"><button>Find a vendor</button></Link>}
            {feat.denialFixer && <Link href="/dashboard/fix"><button>Fix a denied claim</button></Link>}
          </div>
          <p className="muted sans" style={{ fontSize: 14, marginTop: 10 }}>
            Upload booklists and supply lists, annotate a receipt or booklist, or black out the parts of a
            bank statement a reviewer doesn't need before it goes in your packet. Everything stays private to your account.
          </p>
        </div>

        {feat.coCurricularChecklist && <CocurricularGuide />}
        {feat.coCurricularChecklist && <ExtracurricularGuide />}
        </Collapsible>

        {feat.homeschoolCompliance && hasHomeschool && <ComplianceTracker userId={user.id} initialDone={complianceDone} />}

        {stateConfig?.code === "UT" && (
          <div className="card">
            <h2>Budget this year <span className="muted sans" style={{ fontSize: 13, fontWeight: 400 }}>· Utah caps · {BY.label}</span></h2>
            <p className="muted sans" style={{ fontSize: 13, marginTop: -4, marginBottom: 12 }}>
              Utah caps extracurricular and PE at 20% of each student's award, and transportation at $750/year.
              Set a student's award in <Link href="/dashboard/settings" style={{ color: "var(--navy2)" }}>Settings</Link> to track these.
            </p>
            <style>{`
              .sb-item summary { list-style: none; }
              .sb-item summary::-webkit-details-marker { display: none; }
              .sb-chev { transition: transform .15s ease; }
              .sb-item[open] .sb-chev { transform: rotate(180deg); }
            `}</style>
            {kids.map((k, ki) => {
              const award = Number(k.award_amount) || 0;
              const utUsed = (key) => (claims || [])
                .filter(c => c.kid_id === k.id && utCategoryCapKey(c.category) === key && inBudgetYear(c, BY))
                .reduce((s, c) => s + (Number(c.amount) || 0), 0);
              return (
                <details key={k.id} name="utbudget" open={ki === 0} className="kid sb-item" style={{ display: "block", padding: 0, marginBottom: 10 }}>
                  <summary style={{ cursor: "pointer", padding: "13px 16px", display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="sans" style={{ fontWeight: 700, fontSize: 14 }}>
                      {k.first_name}
                      <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}> · award {award ? money(award) : "not set"}</span>
                    </span>
                    <span style={{ flex: 1 }} />
                    <span className="sb-chev" aria-hidden="true" style={{ color: "var(--navy2)", fontSize: 12 }}>▼</span>
                  </summary>
                  <div style={{ padding: "0 16px 14px" }}>
                  {award > 0 ? utCaps(award).map(cap => {
                    const u = utUsed(cap.key);
                    const pct = cap.amount ? Math.min(100, (u / cap.amount) * 100) : 0;
                    const over = u > cap.amount;
                    return (
                      <div key={cap.key} style={{ marginBottom: 8 }}>
                        <div className="sans" style={{ display: "flex", fontSize: 12.5, marginBottom: 3 }}>
                          <span className="muted">{cap.label}</span>
                          <span style={{ flex: 1 }} />
                          <span style={{ fontWeight: 700, color: over ? "var(--red)" : "var(--muted)" }}>{money(u)} / {money(cap.amount)}</span>
                        </div>
                        <div style={{ height: 8, background: "#eef2f7", borderRadius: 5, overflow: "hidden" }}>
                          <div style={{ width: `${pct}%`, height: "100%", background: over ? "var(--red)" : "var(--navy2)" }} />
                        </div>
                      </div>
                    );
                  }) : <p className="finenote">Add {k.first_name}'s award in Settings to see the 20% / 20% / $750 caps.</p>}
                  </div>
                </details>
              );
            })}
          </div>
        )}

        {feat.quarterlyDeadlines && (
          <div className="card">
            <h2>Documentation deadlines <span className="muted sans" style={{ fontSize: 13, fontWeight: 400 }}>· {stateConfig.programShort}</span></h2>
            <p className="muted sans" style={{ fontSize: 13, marginTop: -4, marginBottom: 10 }}>
              Upload receipts and documentation by the end of the month after each quarter, or you may have to repay the purchase.
            </p>
            <div style={{ display: "grid", gap: 6 }}>
              {(stateConfig.deadlines || []).map(d => (
                <div key={d.q} className="sans" style={{ display: "flex", fontSize: 13.5, borderBottom: "1px solid var(--line)", paddingBottom: 5 }}>
                  <span style={{ flex: 1 }}>Q{d.q} · {d.dates}</span>
                  <span style={{ fontWeight: 700, color: "var(--navy)" }}>Due {d.due}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {showCaps && (
        <div className="card">
          <h2>Budget &amp; tracking <span className="muted sans" style={{ fontSize: 13, fontWeight: 400 }}>· {BY.label}</span></h2>
          <p className="muted sans" style={{ fontSize: 13, marginTop: -4, marginBottom: 12 }}>
            Capped categories per student, and where you log marketplace or approved spend that feeds them. Adds up claims plus
            anything you log, dated Jul–Jun. Technology counts base price (before tax &amp; shipping).
          </p>
          <style>{`
            .sb-item summary { list-style: none; }
            .sb-item summary::-webkit-details-marker { display: none; }
            .sb-chev { transition: transform .15s ease; }
            .sb-item[open] .sb-chev { transform: rotate(180deg); }
          `}</style>
          <p className="finenote" style={{ marginTop: -6, marginBottom: 10 }}>Tap a student to open just their budget — the others collapse.</p>
          {kids.map((k, ki) => {
            const caps = annualCaps(k.funding_tier);
            return (
            <details key={k.id} name="studentbudget" open={ki === 0} className="kid sb-item" style={{ display: "block", padding: 0, marginBottom: 10 }}>
              <summary style={{ cursor: "pointer", padding: "13px 16px", display: "flex", alignItems: "center", gap: 8 }}>
                <span className="sans" style={{ fontWeight: 700, fontSize: 14 }}>
                  {k.first_name}
                  <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}> · {k.funding_tier === "succeed" ? "Succeed" : "Standard"} funding</span>
                </span>
                <span style={{ flex: 1 }} />
                <span className="sb-chev" aria-hidden="true" style={{ color: "var(--navy2)", fontSize: 12 }}>▼</span>
              </summary>
              <div style={{ padding: "0 16px 14px" }}>
                {CAP_META.map(cm => {
                  const cap = { ...cm, amount: caps[cm.key] };
                  const u = usedBy(k.id, cap.key);
                  const pct = Math.min(100, (u / cap.amount) * 100);
                  const over = u > cap.amount;
                  return (
                    <div key={cap.key} style={{ marginBottom: 8 }}>
                      <div className="sans" style={{ display: "flex", fontSize: 12.5, marginBottom: 3 }}>
                        <span className="muted">{cap.label}</span>
                        <span style={{ flex: 1 }} />
                        <span style={{ fontWeight: 700, color: over ? "var(--red)" : "var(--muted)" }}>
                          {money(u)} / {money(cap.amount)}
                        </span>
                      </div>
                      <div style={{ height: 8, background: "#eef2f7", borderRadius: 5, overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: over ? "var(--red)" : "var(--navy2)" }} />
                      </div>
                    </div>
                  );
                })}
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
                  <CapLogger kid={k} entries={(capEntries || []).filter(e => e.kid_id === k.id)} bare />
                </div>
              </div>
            </details>
          );})}
        </div>
        )}
      </main>
    </>
  );
}
