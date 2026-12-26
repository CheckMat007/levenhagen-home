import type { SupabaseClient } from "@supabase/supabase-js";

type SmartEventPayload = Record<string, unknown>;

const laundryDoses: Record<string, { detergent: number; softener: number }> = {
  un: { detergent: 1, softener: 1 },
  L: { detergent: 0.1, softener: 0.05 },
  ml: { detergent: 100, softener: 50 },
  Kg: { detergent: 0.06, softener: 0.05 },
  g: { detergent: 60, softener: 50 },
};

async function updateMaintenance(
  supabase: SupabaseClient,
  householdId: string,
  search: string,
  increment: number,
) {
  const { data, error } = await supabase
    .from("maintenances")
    .select("id,current_value")
    .eq("household_id", householdId)
    .ilike("title", `%${search}%`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return;

  const { error: updateError } = await supabase
    .from("maintenances")
    .update({ current_value: Number(data.current_value) + increment })
    .eq("id", data.id)
    .eq("household_id", householdId);
  if (updateError) throw updateError;
}

async function consumeMatchingItem(
  supabase: SupabaseClient,
  householdId: string,
  search: string,
  product: "detergent" | "softener",
) {
  const { data: items, error } = await supabase
    .from("inventory_items")
    .select("id,quantity,unit")
    .eq("household_id", householdId)
    .ilike("name", `%${search}%`)
    .limit(1);
  if (error) throw error;
  const item = items?.[0];
  if (!item) return;

  const dose = laundryDoses[item.unit]?.[product];
  if (dose === undefined) throw new Error(`Unidade de estoque não suportada para o ciclo de lavagem: ${item.unit}.`);
  const amount = Math.min(dose, Number(item.quantity));
  if (amount <= 0) return;
  const nextQuantity = Math.max(0, Number(item.quantity) - amount);
  const { error: updateError } = await supabase
    .from("inventory_items")
    .update({ quantity: nextQuantity, updated_at: new Date().toISOString() })
    .eq("id", item.id)
    .eq("household_id", householdId);
  if (updateError) throw updateError;

  const { error: logError } = await supabase.from("consumption_logs").insert({
    household_id: householdId,
    item_id: item.id,
    action: "consume",
    quantity_delta: amount,
  });
  if (logError) throw logError;
}

export async function processSmartEvent(
  supabase: SupabaseClient,
  householdId: string,
  eventType: string,
  payload: SmartEventPayload,
  source: string,
) {
  if (eventType === "washer_cycle_complete") {
    await consumeMatchingItem(supabase, householdId, "sabão", "detergent");
    await consumeMatchingItem(supabase, householdId, "amaciante", "softener");
    await updateMaintenance(supabase, householdId, "tambor", 1);
  } else if (eventType === "ac_usage_hours") {
    const hours = Number(payload.hours ?? 1);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 1000) {
      throw new Error("O valor de horas deve estar entre 0 e 1000.");
    }
    await updateMaintenance(supabase, householdId, "ar-condicionado", hours);
  } else if (eventType === "alexa_add_item") {
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (!name || name.length > 120) throw new Error("Informe um nome de item válido.");
    const { data: existing, error } = await supabase
      .from("inventory_items")
      .select("id,min_quantity")
      .eq("household_id", householdId)
      .eq("name", name)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (existing) {
      const { error: updateError } = await supabase
        .from("inventory_items")
        .update({ quantity: 0, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
        .eq("household_id", householdId);
      if (updateError) throw updateError;
    } else {
      const { error: insertError } = await supabase.from("inventory_items").insert({
        household_id: householdId,
        name,
        quantity: 0,
        min_quantity: 1,
      });
      if (insertError) throw insertError;
    }
  } else {
    throw new Error("Tipo de evento não reconhecido.");
  }

  const { error } = await supabase.from("smart_events").insert({
    household_id: householdId,
    source,
    event_type: eventType,
    payload,
  });
  if (error) throw error;
}
