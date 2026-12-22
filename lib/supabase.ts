import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && anon);

/* Remember-me: persistent client stores the session in localStorage
   (survives browser close); session-only client uses sessionStorage
   (cleared when the tab/browser closes). */
const clients: Record<string, SupabaseClient> = {};
export function getSupabase(remember = true): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  const key = remember ? "persistent" : "session";
  if (!clients[key]) {
    clients[key] = createClient(url as string, anon as string, {
      auth: {
        storage: typeof window !== "undefined" ? (remember ? window.localStorage : window.sessionStorage) : undefined,
        storageKey: "solo-levelling-auth",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clients[key];
}
/** Back-compat default (persistent). Prefer getSupabase(remember). */
export const supabase: SupabaseClient | null = getSupabase(true);

export const REMEMBER_PREF_KEY = "solo-remember-me";
export const REMEMBERED_EMAIL_KEY = "solo-remembered-email";
