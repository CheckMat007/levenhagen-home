import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { processSmartEvent } from "@/lib/smart-home";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { event_type?: unknown; payload?: unknown };
    if (
      typeof body.event_type !== "string" ||
      !body.payload ||
      typeof body.payload !== "object" ||
      Array.isArray(body.payload)
    ) {
      return NextResponse.json({ error: "Evento e payload válidos são obrigatórios." }, { status: 400 });
    }
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    await processSmartEvent(
      supabase,
      householdId,
      body.event_type,
      body.payload as Record<string, unknown>,
      "simulador",
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível simular o evento.";
    const status = message.includes("sessão") ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
