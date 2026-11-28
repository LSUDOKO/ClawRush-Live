// Browser Supabase client (anon key only; RLS decides what it may read or write).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const supabaseReady = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!supabaseReady) throw new Error("Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY)");
  if (!client) client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, storageKey: "clawrush.live.auth" } });
  return client;
}

/** Base URL of the edge functions, e.g. `${fnUrl}/voice/announce`. */
export const fnUrl = `${SUPABASE_URL}/functions/v1`;
/** Headers the Supabase gateway needs for functions that verify the JWT (anon key works). */
export const fnHeaders = (): Record<string, string> => ({ apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` });

/** Every visitor gets a real (anonymous) Supabase identity, used for chat and presence. */
export async function ensureAnonSession() {
  const c = sb();
  const { data } = await c.auth.getSession();
  if (data.session) return data.session;
  const r = await c.auth.signInAnonymously();
  if (r.error) throw r.error;
  return r.data.session!;
}
