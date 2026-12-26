import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { getHouseholdId } from "@/lib/household";
import { getInventoryForecast } from "@/lib/inventory-forecast";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "A integração com Gemini não está configurada." }, { status: 503 });
  }

  try {
    const body = await request.json() as { question?: unknown };
    if (body.question !== undefined && typeof body.question !== "string") {
      return NextResponse.json({ error: "A pergunta deve ser um texto." }, { status: 400 });
    }
    const requestedQuestion = typeof body.question === "string" ? body.question.trim().slice(0, 500) : "";
    const question = requestedQuestion || "Analise a despensa e o ritmo de consumo, indique itens para comprar em breve e sugira até três ações práticas para a casa.";

    const supabase = await createClient();
    const householdId = await getHouseholdId(supabase);
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    const monthStart = startOfMonth.toISOString().slice(0, 10);
    const [
      { data: transactions, error: transactionsError },
      { data: logs, error: logsError },
      { data: maintenance, error: maintenanceError },
      { data: inventoryData, error: inventoryError },
    ] =
      await Promise.all([
        supabase.from("transactions").select("title,amount,type,category,date")
          .eq("household_id", householdId).gte("date", monthStart).limit(150),
        supabase.from("consumption_logs").select("action,quantity_delta,unit_price,created_at,inventory_items(name)")
          .eq("household_id", householdId).order("created_at", { ascending: false }).limit(200),
        supabase.from("maintenances").select("title,trigger_type,current_value,target_value,unit_label,next_due_date,estimated_cost")
          .eq("household_id", householdId).limit(40),
        supabase.from("inventory_items")
          .select("id,name,category,quantity,min_quantity,unit,avg_days_per_unit")
          .eq("household_id", householdId).order("name"),
      ]);
    if (transactionsError) throw transactionsError;
    if (logsError) throw logsError;
    if (maintenanceError) throw maintenanceError;
    if (inventoryError) throw inventoryError;

    const inventoryForecast = getInventoryForecast((inventoryData ?? []).map((item) => ({
      ...item,
      quantity: Number(item.quantity),
      min_quantity: Number(item.min_quantity),
      avg_days_per_unit: item.avg_days_per_unit === null ? null : Number(item.avg_days_per_unit),
    })));

    const prompt = [
      "Você é a Inteligência LarEmDia, assistente de economia doméstica.",
      "Responda em português brasileiro, com tom acolhedor e dicas práticas, claras e baseadas somente nos dados fornecidos.",
      "Analise ativamente a despensa: use a previsão de dias até acabar quando houver histórico, destaque itens que podem acabar em até 14 dias e sugira considerá-los na próxima compra.",
      "Não invente consumo, preços, itens, valores ou datas. Para itens sem média de uso, diga que ainda faltam registros de consumo. Não solicite dados pessoais.",
      `Pergunta da família: ${question}`,
      `Movimentações deste mês: ${JSON.stringify(transactions ?? [])}`,
      `Estoque e previsão de consumo (dias até acabar estimados pela média registrada): ${JSON.stringify(inventoryForecast)}`,
      `Registros recentes de consumo e reposição: ${JSON.stringify(logs ?? [])}`,
      `Manutenções cadastradas: ${JSON.stringify(maintenance ?? [])}`,
    ].join("\n\n");
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({ model: "gemini-3.5-flash-lite", contents: prompt });
    const content = response.text?.trim();
    if (!content) throw new Error("O Gemini retornou uma resposta vazia.");

    const { error: saveError } = await supabase.from("ai_insights").insert({
      household_id: householdId,
      question,
      content,
    });
    if (saveError) throw saveError;
    return NextResponse.json({ question, content });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível gerar as dicas.";
    const status = message.includes("sessão") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
