-- SECURITY FIX. Run once in the Supabase SQL editor. Safe to re-run.
--
-- public.reset_user_data(target_email) is an admin tool: it deletes a user's
-- students, claims, pre-approvals, syllabi, documents, vendors, and uploaded
-- files by email. It is SECURITY DEFINER (bypasses row-level security) and does
-- not check who is calling it. Supabase grants EXECUTE to anon and
-- authenticated by default, so it was callable through the public API
-- (/rest/v1/rpc/reset_user_data) with only the public anon key.
--
-- The app never calls it. Revoking API access keeps it usable from the SQL
-- editor (postgres / service_role) while closing the public endpoint.
revoke execute on function public.reset_user_data(text) from public, anon, authenticated;

-- Check: anon and authenticated should both be false.
select r.rolname, has_function_privilege(r.rolname, 'public.reset_user_data(text)', 'EXECUTE') as can_execute
from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'postgres');
