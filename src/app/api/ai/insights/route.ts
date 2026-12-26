import { NextResponse } from "next/server";
import { generateHouseholdInsight } from "@/lib/ai-household-insight";
import { getHouseholdId } from "@/lib/household";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "A integração com Gemini não está configurada." }, { status: 503 });
  }

  try {
    const body = await request.json() as { question?: unknown };
    if (body.question !== undefined && typeof body.question !== "string") {
      return NextResponse.json({ error: "A pergunta deve ser um texto." }, { status: 400 });
    }
    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const requestedQuestion = typeof body.question === "string" ? body.question.trim().slice(0, 500) : "";
    const insight = await generateHouseholdInsight(supabase, householdId, requestedQuestion);
    return NextResponse.json(insight);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível gerar as dicas.";
    const status = message.includes("sessão") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
