import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sendHouseholdNotifications } from "@/lib/push-notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncTuyaDevices } from "@/lib/tuya";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "CRON_SECRET não está configurado." }, { status: 503 });
  }

  const providedSecret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expected = Buffer.from(cronSecret);
  const provided = Buffer.from(providedSecret);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const supabase = createAdminClient();
    const { data: households, error } = await supabase.from("households").select("id").limit(2);
    if (error) throw error;
    if (households?.length !== 1) {
      throw new Error("A sincronização automática espera exatamente uma casa cadastrada.");
    }

    const householdId = households[0].id;
    const deviceSync = await syncTuyaDevices(supabase, householdId);
    const push = await sendHouseholdNotifications(supabase, householdId);
    return NextResponse.json({ syncedDevices: deviceSync.synced, ...push });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na rotina automática da casa.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
