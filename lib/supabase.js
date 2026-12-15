import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

export const supabase =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false
        }
      })
    : null;

export function hasSupabase() {
  return Boolean(supabase);
}

export function requireSupabase() {
  if (!supabase) {
    const err = new Error(
      "Supabase ulanmagan: .env faylida SUPABASE_SERVICE_ROLE_KEY ni kiriting."
    );
    err.status = 503;
    throw err;
  }
  return supabase;
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function randomCode(bytes = 16) {
  return crypto.randomBytes(bytes).toString("hex");
}
