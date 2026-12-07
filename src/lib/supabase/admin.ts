import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * The Supabase secret key. Accepts either name: SUPABASE_SERVICE_ROLE_KEY (legacy "service_role" key)
 * or SUPABASE_SECRET_KEY (new "sb_secret_…" key, which Supabase's Vercel integration adds).
 */
export const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
export const hasServiceKey = () => serviceKey().length > 20;

/** Service-role client. Server-only: bypasses RLS. Use sparingly. */
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey(), { auth: { persistSession: false } });
}
