import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "A integração com Gemini não está configurada." }, { status: 503 });
  }

  let question: string | undefined;
  try {
    const body = await request.json() as { question?: unknown };
    if (body.question !== undefined && typeof body.question !== "string") {
      return NextResponse.json({ error: "A pergunta deve ser um texto." }, { status: 400 });
    }
    question = typeof body.question === "string" ? body.question.trim().slice(0, 500) : undefined;

    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    const monthStart = startOfMonth.toISOString().slice(0, 10);
    const [{ data: transactions, error: transactionsError }, { data: logs, error: logsError }, { data: maintenance, error: maintenanceError }] =
      await Promise.all([
        supabase.from("transactions").select("title,amount,type,category,date")
          .eq("household_id", householdId).gte("date", monthStart).limit(150),
        supabase.from("consumption_logs").select("action,quantity_delta,unit_price,created_at,inventory_items(name)")
          .eq("household_id", householdId).order("created_at", { ascending: false }).limit(80),
        supabase.from("maintenances").select("title,trigger_type,current_value,target_value,next_due_date,estimated_cost")
          .eq("household_id", householdId).limit(40),
      ]);
    if (transactionsError) throw transactionsError;
    if (logsError) throw logsError;
    if (maintenanceError) throw maintenanceError;

    const prompt = [
      "Você é a Inteligência LarEmDia, assistente de economia doméstica.",
      "Responda em português brasileiro, com tom acolhedor e dicas práticas, concisas e baseadas somente nos dados fornecidos.",
      "Não invente valores e não solicite dados pessoais. Se faltarem dados, diga isso.",
      `Pergunta da família: ${question || "Analise o mês e sugira até três ações simples para economizar."}`,
      `Movimentações deste mês: ${JSON.stringify(transactions ?? [])}`,
      `Variações e registros de consumo de estoque: ${JSON.stringify(logs ?? [])}`,
      `Manutenções cadastradas: ${JSON.stringify(maintenance ?? [])}`,
    ].join("\n\n");
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({ model: "gemini-3.5-flash-lite", contents: prompt });
    const content = response.text?.trim();
    if (!content) throw new Error("O Gemini retornou uma resposta vazia.");

    const { error: saveError } = await supabase.from("ai_insights").insert({
      household_id: householdId,
      content,
    });
    if (saveError) throw saveError;
    return NextResponse.json({ content });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível gerar as dicas.";
    const status = message.includes("sessão") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
