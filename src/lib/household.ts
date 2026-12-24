import type { SupabaseClient } from "@supabase/supabase-js";

export async function getHouseholdId(supabase: SupabaseClient) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Sua sessão expirou. Entre novamente.");
  const ownerEmail = process.env.APP_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail) throw new Error("Configure APP_OWNER_EMAIL no servidor.");
  if (user.email?.trim().toLowerCase() !== ownerEmail) {
    throw new Error("Esta conta não está autorizada a usar o LarEmDia.");
  }

  const { data, error } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Nenhuma família vinculada à conta. Saia e entre novamente para configurar.");
  return data.household_id as string;
}
