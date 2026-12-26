import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { createClient } from "@/lib/supabase/server";
import { syncTuyaDevices } from "@/lib/tuya";

export const runtime = "nodejs";

export async function POST() {
  try {
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const result = await syncTuyaDevices(supabase, householdId);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível sincronizar os dispositivos.";
    const status = message.includes("sessão") ? 401
      : message.startsWith("Configure TUYA_") ? 503
        : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
