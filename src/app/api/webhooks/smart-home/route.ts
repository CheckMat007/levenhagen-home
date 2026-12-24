import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { processSmartEvent } from "@/lib/smart-home";

export async function POST(request: Request) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook não configurado no servidor." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  let body: { household_id?: unknown; event_type?: unknown; payload?: unknown; source?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Corpo JSON inválido." }, { status: 400 });
  }
  if (
    typeof body.household_id !== "string" ||
    typeof body.event_type !== "string" ||
    !body.payload ||
    typeof body.payload !== "object" ||
    Array.isArray(body.payload)
  ) {
    return NextResponse.json({ error: "household_id, event_type e payload são obrigatórios." }, { status: 400 });
  }

  try {
    await processSmartEvent(
      createAdminClient(),
      body.household_id,
      body.event_type,
      body.payload as Record<string, unknown>,
      typeof body.source === "string" ? body.source : "webhook",
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao processar evento.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
