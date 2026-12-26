import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { createClient } from "@/lib/supabase/server";

type SubscriptionBody = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
};

export async function POST(request: Request) {
  let body: SubscriptionBody;
  try {
    body = await request.json() as SubscriptionBody;
  } catch {
    return NextResponse.json({ error: "Assinatura de notificações inválida." }, { status: 400 });
  }
  if (
    typeof body.endpoint !== "string" ||
    typeof body.keys?.p256dh !== "string" ||
    typeof body.keys?.auth !== "string" ||
    body.endpoint.length > 2048 ||
    body.keys.p256dh.length > 256 ||
    body.keys.auth.length > 256
  ) {
    return NextResponse.json({ error: "Assinatura de notificações inválida." }, { status: 400 });
  }
  try {
    if (new URL(body.endpoint).protocol !== "https:") {
      return NextResponse.json({ error: "O endpoint de notificação precisa usar HTTPS." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Endpoint de notificação inválido." }, { status: 400 });
  }

  try {
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const { error } = await supabase.from("push_subscriptions").upsert({
      household_id: householdId,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      user_agent: request.headers.get("user-agent")?.slice(0, 500) ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "household_id,endpoint" });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível ativar as notificações.";
    const status = message.includes("sessão") ? 401 : message.includes("não está autorizada") ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: Request) {
  let body: { endpoint?: unknown };
  try {
    body = await request.json() as { endpoint?: unknown };
  } catch {
    return NextResponse.json({ error: "Endpoint de notificação inválido." }, { status: 400 });
  }
  if (typeof body.endpoint !== "string" || body.endpoint.length > 2048) {
    return NextResponse.json({ error: "Endpoint de notificação inválido." }, { status: 400 });
  }
  try {
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const { error } = await supabase.from("push_subscriptions")
      .delete()
      .eq("household_id", householdId)
      .eq("endpoint", body.endpoint);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível desativar as notificações.";
    const status = message.includes("sessão") ? 401 : message.includes("não está autorizada") ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
