import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { syncLGWasherDevices } from "@/lib/lg-thinq";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST() {
  try {
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const result = await syncLGWasherDevices(supabase, householdId);
    if (!result.configured) {
      return NextResponse.json({ error: "Configure as variáveis LG ThinQ no servidor antes de sincronizar." }, { status: 503 });
    }
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível consultar a lava-roupas LG.";
    const status = message.includes("sessão") ? 401 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
