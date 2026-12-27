import type { SupabaseClient } from "@supabase/supabase-js";
import { generateHouseholdInsight } from "@/lib/ai-household-insight";
import { calculateNextCalendarDueDate, type MaintenanceUnit } from "@/lib/maintenance-units";
import { processSmartEvent } from "@/lib/smart-home";

type Slot = { value?: string };
type AlexaIntentRequest = {
  name?: string;
  slots?: Record<string, Slot>;
};
type AlexaRequest = {
  type?: string;
  intent?: AlexaIntentRequest;
};
type AlexaEnvelope = {
  session?: {
    application?: { applicationId?: string };
    attributes?: Record<string, unknown>;
  };
  context?: {
    System?: { application?: { applicationId?: string } };
  };
  request?: AlexaRequest;
};
type FamilyProfile = { id: string; name: string };
type InventoryItem = {
  id: string;
  name: string;
  quantity: number | string;
  min_quantity: number | string;
  unit: string;
};
type SessionState = {
  pendingAction?: PendingAction;
  taskDraft?: TaskDraft;
  billDraft?: BillDraft;
  inventoryDraft?: InventoryDraft;
  inventoryAdjustmentDraft?: InventoryAdjustmentDraft;
  transactionDraft?: TransactionDraft;
  maintenanceDraft?: MaintenanceDraft;
  maintenanceIncrementDraft?: MaintenanceIncrementDraft;
};
type TaskDraft = {
  title: string;
  dueDate: string | null;
  createdByProfileId?: string;
  assignedProfileId?: string | null;
};
type BillDraft = {
  title: string | null;
  amount: number;
  recurring: boolean;
  category: string;
  profileId: string | null;
  dueDate: string | null;
};
type InventoryDraft = { quantity: number; minimum: number; unit: string; category: string };
type InventoryAdjustmentDraft = { action: "consume" | "restock"; quantity: number; unit: string };
type TransactionDraft = { type: "income" | "expense"; amount: number; date: string };
type MaintenanceDraft = { target: number; unit: MaintenanceUnit; estimatedCost: number | null };
type MaintenanceIncrementDraft = { amount: number; unit: MaintenanceUnit };
type PendingAction =
  | { kind: "add-pantry-item"; name: string }
  | { kind: "create-inventory-item"; name: string; quantity: number; minimum: number; unit: string; category: string }
  | { kind: "adjust-inventory"; itemId: string; itemName: string; quantity: number; action: "consume" | "restock" }
  | { kind: "remove-inventory-item"; itemId: string; itemName: string }
  | { kind: "finish-purchase"; total: number }
  | { kind: "add-transaction"; title: string; amount: number; type: "income" | "expense"; date: string; category: string; profileId: string | null }
  | { kind: "add-bill"; title: string; amount: number; dueDate: string; recurring: boolean; category: string; profileId: string | null }
  | { kind: "pay-bill"; billId: string; title: string }
  | { kind: "create-task"; title: string; dueDate: string | null; createdByProfileId: string; assignedProfileId: string | null }
  | { kind: "task-status"; taskId: string; title: string; status: "pending" | "completed" }
  | { kind: "add-maintenance"; title: string; target: number; unit: MaintenanceUnit; nextDueDate: string | null; estimatedCost: number | null }
  | { kind: "complete-maintenance"; maintenanceId: string; title: string; nextDueDate: string | null; includeCost: boolean }
  | { kind: "increment-maintenance"; maintenanceId: string; title: string; amount: number; unit: MaintenanceUnit }
  | { kind: "add-profile"; name: string }
  | { kind: "rename-profile"; profileId: string; oldName: string; newName: string };
type SkillContext = {
  supabase: SupabaseClient;
  householdId: string;
  profiles: FamilyProfile[];
};
class AlexaUserError extends Error {}

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const supportedCategories = ["Alimentos", "Temperos", "Bebidas", "Limpeza", "Lavanderia", "Higiene pessoal", "Pet", "Outros"];
const inventorySteps: Record<string, number> = { un: 1, L: 0.1, ml: 50, Kg: 0.1, g: 10 };
const inventoryFactors: Record<string, { dimension: string; factor: number }> = {
  un: { dimension: "unit", factor: 1 },
  L: { dimension: "volume", factor: 1000 },
  ml: { dimension: "volume", factor: 1 },
  Kg: { dimension: "mass", factor: 1000 },
  g: { dimension: "mass", factor: 1 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractCategorySuffix(text: string) {
  const suffix = text.match(/\s+na categoria\s+(.+)$/i);
  if (!suffix || suffix.index === undefined) return { text: text.trim(), category: "Outros" };
  const category = suffix[1].trim();
  if (!category || category.length > 60) throw new AlexaUserError("A categoria deve ter até 60 caracteres.");
  return { text: text.slice(0, suffix.index).trim(), category };
}

function readSessionState(value: unknown): SessionState {
  if (!isRecord(value)) return {};
  const state: SessionState = {};
  if (isTaskDraft(value.taskDraft)) state.taskDraft = value.taskDraft;
  if (isBillDraft(value.billDraft)) state.billDraft = value.billDraft;
  if (isInventoryDraft(value.inventoryDraft)) state.inventoryDraft = value.inventoryDraft;
  if (isInventoryAdjustmentDraft(value.inventoryAdjustmentDraft)) state.inventoryAdjustmentDraft = value.inventoryAdjustmentDraft;
  if (isTransactionDraft(value.transactionDraft)) state.transactionDraft = value.transactionDraft;
  if (isMaintenanceDraft(value.maintenanceDraft)) state.maintenanceDraft = value.maintenanceDraft;
  if (isMaintenanceIncrementDraft(value.maintenanceIncrementDraft)) state.maintenanceIncrementDraft = value.maintenanceIncrementDraft;
  if (isPendingAction(value.pendingAction)) state.pendingAction = value.pendingAction;
  return state;
}

function isTaskDraft(value: unknown): value is TaskDraft {
  return isRecord(value) &&
    typeof value.title === "string" &&
    (value.dueDate === null || typeof value.dueDate === "string") &&
    (value.createdByProfileId === undefined || typeof value.createdByProfileId === "string") &&
    (value.assignedProfileId === undefined || value.assignedProfileId === null || typeof value.assignedProfileId === "string");
}

function isBillDraft(value: unknown): value is BillDraft {
  return isRecord(value) &&
    (value.title === null || typeof value.title === "string") &&
    typeof value.amount === "number" &&
    typeof value.recurring === "boolean" &&
    typeof value.category === "string" &&
    (value.profileId === null || typeof value.profileId === "string") &&
    (value.dueDate === null || typeof value.dueDate === "string");
}

function isInventoryDraft(value: unknown): value is InventoryDraft {
  return isRecord(value) && typeof value.quantity === "number" &&
    typeof value.minimum === "number" && typeof value.unit === "string" &&
    typeof value.category === "string";
}

function isInventoryAdjustmentDraft(value: unknown): value is InventoryAdjustmentDraft {
  return isRecord(value) && (value.action === "consume" || value.action === "restock") &&
    typeof value.quantity === "number" && typeof value.unit === "string";
}

function isTransactionDraft(value: unknown): value is TransactionDraft {
  return isRecord(value) && (value.type === "income" || value.type === "expense") &&
    typeof value.amount === "number" && typeof value.date === "string";
}

function isMaintenanceDraft(value: unknown): value is MaintenanceDraft {
  return isRecord(value) && typeof value.target === "number" &&
    typeof value.unit === "string" &&
    (value.estimatedCost === null || typeof value.estimatedCost === "number");
}

function isMaintenanceIncrementDraft(value: unknown): value is MaintenanceIncrementDraft {
  return isRecord(value) && typeof value.amount === "number" && typeof value.unit === "string";
}

function isPendingAction(value: unknown): value is PendingAction {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "add-pantry-item":
      return typeof value.name === "string";
    case "create-inventory-item":
      return typeof value.name === "string" && typeof value.quantity === "number" &&
        typeof value.minimum === "number" && typeof value.unit === "string" && typeof value.category === "string";
    case "adjust-inventory":
      return typeof value.itemId === "string" && typeof value.itemName === "string" &&
        typeof value.quantity === "number" && (value.action === "consume" || value.action === "restock");
    case "remove-inventory-item":
      return typeof value.itemId === "string" && typeof value.itemName === "string";
    case "finish-purchase":
      return typeof value.total === "number";
    case "add-transaction":
      return typeof value.title === "string" && typeof value.amount === "number" &&
        (value.type === "income" || value.type === "expense") && typeof value.date === "string" &&
        typeof value.category === "string" &&
        (value.profileId === null || typeof value.profileId === "string");
    case "add-bill":
      return typeof value.title === "string" && typeof value.amount === "number" &&
        typeof value.dueDate === "string" && typeof value.recurring === "boolean" &&
        typeof value.category === "string" &&
        (value.profileId === null || typeof value.profileId === "string");
    case "pay-bill":
      return typeof value.billId === "string" && typeof value.title === "string";
    case "create-task":
      return typeof value.title === "string" &&
        (value.dueDate === null || typeof value.dueDate === "string") &&
        typeof value.createdByProfileId === "string" &&
        (value.assignedProfileId === null || typeof value.assignedProfileId === "string");
    case "task-status":
      return typeof value.taskId === "string" && typeof value.title === "string" &&
        (value.status === "pending" || value.status === "completed");
    case "add-maintenance":
      return typeof value.title === "string" && typeof value.target === "number" &&
        typeof value.unit === "string" && (value.nextDueDate === null || typeof value.nextDueDate === "string") &&
        (value.estimatedCost === null || typeof value.estimatedCost === "number");
    case "complete-maintenance":
      return typeof value.maintenanceId === "string" && typeof value.title === "string" &&
        (value.nextDueDate === null || typeof value.nextDueDate === "string") && typeof value.includeCost === "boolean";
    case "increment-maintenance":
      return typeof value.maintenanceId === "string" && typeof value.title === "string" &&
        typeof value.amount === "number" && typeof value.unit === "string";
    case "add-profile":
      return typeof value.name === "string";
    case "rename-profile":
      return typeof value.profileId === "string" && typeof value.oldName === "string" && typeof value.newName === "string";
    default:
      return false;
  }
}

function slot(intent: AlexaIntentRequest | undefined, name: string) {
  return intent?.slots?.[name]?.value?.trim() ?? "";
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function parseNumber(value: string, label: string, allowZero = false) {
  const parsed = Number(value.replace(",", ".").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(parsed) || parsed < 0 || (!allowZero && parsed === 0) || parsed > 100000000) {
    throw new AlexaUserError(`Não entendi ${label}. Diga um número válido.`);
  }
  return parsed;
}

function requiredNumber(value: string, label: string, allowZero = false) {
  if (!value) throw new AlexaUserError(`Diga ${label}.`);
  return parseNumber(value, label, allowZero);
}

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

function localDate() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function dateSpeech(value: string | null) {
  if (!value) return "sem prazo";
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
}

function extractProfileSuffix(text: string, profiles: FamilyProfile[]) {
  const suffix = text.match(/\s+(?:para(?:\s+o\s+perfil)?|perfil)\s+(.+)$/i);
  if (!suffix || suffix.index === undefined) return { text: text.trim(), profile: null as FamilyProfile | null };
  const profile = findProfile(profiles, suffix[1], false);
  if (!profile) throw new AlexaUserError(`Não encontrei o perfil ${suffix[1]}. Diga um nome cadastrado ou deixe o lançamento compartilhado.`);
  return { text: text.slice(0, suffix.index).trim(), profile };
}

function extractTaskProfile(text: string, profiles: FamilyProfile[], role: "creator" | "assignee") {
  const expression = role === "creator"
    ? /\s+(?:criada?\s+por|perfil\s+criador)\s+(.+)$/i
    : /\s+(?:respons[aá]vel|atribuir\s+para)\s+(.+)$/i;
  const suffix = text.match(expression);
  if (!suffix || suffix.index === undefined) return { text: text.trim(), profile: null as FamilyProfile | null };
  const profile = findProfile(profiles, suffix[1], false);
  if (!profile) throw new AlexaUserError(`Não encontrei o perfil ${suffix[1]}. Use um perfil cadastrado.`);
  return { text: text.slice(0, suffix.index).trim(), profile };
}

function findProfile(profiles: FamilyProfile[], query: string, allowPartial = true) {
  const target = normalize(query);
  if (!target) return null;
  const exact = profiles.find((profile) => normalize(profile.name) === target);
  if (exact || !allowPartial) return exact ?? null;
  const matches = profiles.filter((profile) => normalize(profile.name).includes(target) || target.includes(normalize(profile.name)));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new AlexaUserError(`Encontrei mais de um perfil: ${matches.map((profile) => profile.name).join(", ")}. Diga o nome completo.`);
  return null;
}

function findByName<T extends { name?: string; title?: string }>(items: T[], query: string, entity: string) {
  const target = normalize(query);
  if (!target) throw new AlexaUserError(`Diga o nome ${entity}.`);
  const label = (item: T) => item.name ?? item.title ?? "";
  const exact = items.filter((item) => normalize(label(item)) === target);
  if (exact.length === 1) return exact[0];
  const matches = items.filter((item) => normalize(label(item)).includes(target) || target.includes(normalize(label(item))));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new AlexaUserError(`Encontrei mais de um ${entity}: ${matches.slice(0, 4).map(label).join(", ")}. Diga o nome completo.`);
  }
  throw new AlexaUserError(`Não encontrei ${entity} com esse nome.`);
}

function unitValue(value: string) {
  const normalized = normalize(value);
  const aliases: Record<string, string> = {
    un: "un", unidade: "un", unidades: "un",
    l: "L", litro: "L", litros: "L",
    ml: "ml", mililitro: "ml", mililitros: "ml",
    kg: "Kg", quilo: "Kg", quilos: "Kg", quilograma: "Kg", quilogramas: "Kg",
    g: "g", grama: "g", gramas: "g",
  };
  return aliases[normalized] ?? null;
}

function maintenanceUnitValue(value: string): MaintenanceUnit | null {
  const normalized = normalize(value);
  const units: Record<string, MaintenanceUnit> = {
    dia: "dias", dias: "dias", mes: "meses", meses: "meses", ano: "anos", anos: "anos",
    hora: "horas", horas: "horas", ciclo: "ciclos", ciclos: "ciclos",
  };
  return units[normalized] ?? null;
}

function convertQuantity(quantity: number, spokenUnit: string, inventoryUnit: string) {
  if (!spokenUnit) return quantity;
  const sourceUnit = unitValue(spokenUnit);
  if (!sourceUnit || !inventoryFactors[sourceUnit] || !inventoryFactors[inventoryUnit]) {
    throw new AlexaUserError("Essa unidade não é válida para o item.");
  }
  const source = inventoryFactors[sourceUnit];
  const target = inventoryFactors[inventoryUnit];
  if (source.dimension !== target.dimension) {
    throw new AlexaUserError(`A unidade falada não combina com a unidade cadastrada para este item, que é ${inventoryUnit}.`);
  }
  return Math.round(quantity * source.factor / target.factor * 1000) / 1000;
}

function response(text: string, state: SessionState = {}, keepSession?: boolean) {
  const continuation = "Mais alguma coisa?";
  const repromptText = "Diga outro pedido ou parar.";
  const spoken = (keepSession === undefined
    ? `${text.slice(0, 7000 - continuation.length - 1)} ${continuation}`
    : text).slice(0, 7000);
  const speech = { type: "PlainText", text: spoken };
  return {
    version: "1.0",
    sessionAttributes: state,
    response: {
      outputSpeech: speech,
      ...(keepSession === false
        ? {}
        : { reprompt: keepSession === undefined ? { type: "PlainText", text: repromptText } : speech }),
      shouldEndSession: keepSession === false,
    },
  };
}

function askToConfirm(action: PendingAction, description: string, state: SessionState = {}) {
  return response(`${description} Sim ou não?`, { ...state, pendingAction: action }, true);
}

function moneySpeech(amount: number) {
  return money.format(amount);
}

function formatList(values: string[], empty: string, limit = 5) {
  if (values.length === 0) return empty;
  const first = values.slice(0, limit).join("; ");
  const remaining = values.length - limit;
  return remaining > 0 ? `${first}; e mais ${remaining} item${remaining === 1 ? "" : "s"}.` : `${first}.`;
}

function inventoryStep(unit: string) {
  return inventorySteps[unit] ?? 1;
}

async function getHouseholdContext(supabase: SupabaseClient): Promise<SkillContext> {
  const { data: households, error: householdError } = await supabase.from("households").select("id").limit(2);
  if (householdError) throw householdError;
  if (households?.length !== 1) throw new AlexaUserError("A integração Alexa exige exatamente uma casa cadastrada.");
  const householdId = households[0].id as string;
  const { data: profiles, error: profilesError } = await supabase.from("family_profiles")
    .select("id,name").eq("household_id", householdId).order("created_at");
  if (profilesError) throw profilesError;
  return { supabase, householdId, profiles: (profiles ?? []) as FamilyProfile[] };
}

async function createPendingTask(
  context: SkillContext,
  draft: TaskDraft,
  state: SessionState,
) {
  if (!draft.createdByProfileId) {
    return response("Quem criou? Diga: criada por [perfil].", { ...state, taskDraft: draft }, true);
  }
  if (draft.assignedProfileId === undefined) {
    return response("Quem fará? Diga: responsável [perfil] ou sem responsável.", { ...state, taskDraft: draft }, true);
  }
  const action: PendingAction = {
    kind: "create-task",
    title: draft.title,
    dueDate: draft.dueDate,
    createdByProfileId: draft.createdByProfileId,
    assignedProfileId: draft.assignedProfileId,
  };
  const creator = context.profiles.find((profile) => profile.id === draft.createdByProfileId)?.name ?? "perfil";
  const assignee = draft.assignedProfileId
    ? context.profiles.find((profile) => profile.id === draft.assignedProfileId)?.name ?? "perfil escolhido"
    : "sem responsável";
  return askToConfirm(action, `Criar ${draft.title}, responsável ${assignee}, criada por ${creator}${draft.dueDate ? `, prazo ${dateSpeech(draft.dueDate)}` : ""}.`, state);
}

async function executePending(context: SkillContext, action: PendingAction) {
  const { supabase, householdId } = context;
  switch (action.kind) {
    case "add-pantry-item": {
      const currentItems = await getInventory(context);
      const existing = currentItems.find((item) => normalize(item.name) === normalize(action.name));
      const itemName = existing?.name ?? action.name;
      await processSmartEvent(supabase, householdId, "alexa_add_item", { name: itemName }, "alexa_skill");
      return `${itemName} foi adicionado à lista de compras.`;
    }
    case "create-inventory-item": {
      const { error } = await supabase.rpc("alexa_add_inventory_item", {
        target_household_id: householdId,
        item_name: action.name,
        item_category: action.category,
        item_quantity: action.quantity,
        minimum_quantity: action.minimum,
        item_unit: action.unit,
      });
      if (error) throw error;
      return `Cadastrei ${action.name} com ${action.quantity} ${action.unit} em estoque.`;
    }
    case "adjust-inventory": {
      const { error } = await supabase.rpc("alexa_adjust_inventory_stock", {
        target_household_id: householdId,
        target_item_id: action.itemId,
        quantity_delta: action.quantity,
        action_type: action.action,
      });
      if (error) {
        if (error.message.includes("Insufficient inventory")) throw new AlexaUserError("O estoque não tem essa quantidade disponível.");
        throw error;
      }
      return action.action === "consume"
        ? `Registrei o consumo de ${action.quantity} do item ${action.itemName}.`
        : `Reabasteci ${action.itemName} em ${action.quantity}.`;
    }
    case "remove-inventory-item": {
      const { data, error } = await supabase.from("inventory_items").delete()
        .eq("id", action.itemId).eq("household_id", householdId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new AlexaUserError("Esse item não existe mais na despensa.");
      return `Excluí ${action.itemName} e o histórico relacionado da despensa.`;
    }
    case "finish-purchase": {
      const { error } = await supabase.rpc("alexa_complete_household_purchase", {
        target_household_id: householdId,
        total_amount: action.total,
      });
      if (error) {
        if (error.message.includes("There are no low-stock items")) throw new AlexaUserError("Não há itens abaixo do mínimo para finalizar a compra.");
        throw error;
      }
      return `Compra da despensa finalizada por ${moneySpeech(action.total)}. Reabasteci os itens baixos e lancei a despesa.`;
    }
    case "add-transaction": {
      const { error } = await supabase.from("transactions").insert({
        household_id: householdId,
        title: action.title,
        amount: action.amount,
        type: action.type,
        category: action.category,
        date: action.date,
        profile_id: action.profileId,
      });
      if (error) throw error;
      return `Registrei ${action.type === "expense" ? "a despesa" : "a receita"} ${action.title}, no valor de ${moneySpeech(action.amount)}${action.profileId ? " no perfil escolhido" : " para a família"}.`;
    }
    case "add-bill": {
      const { error } = await supabase.from("bills").insert({
        household_id: householdId,
        title: action.title,
        amount: action.amount,
        due_date: action.dueDate,
        paid: false,
        category: action.category,
        recurring: action.recurring,
        profile_id: action.profileId,
      });
      if (error) throw error;
      return `Cadastrei a conta ${action.title}, de ${moneySpeech(action.amount)}, vencendo em ${dateSpeech(action.dueDate)}${action.recurring ? " como recorrente" : ""}.`;
    }
    case "pay-bill": {
      const { error } = await supabase.rpc("alexa_pay_household_bill", {
        target_household_id: householdId,
        target_bill_id: action.billId,
      });
      if (error) {
        if (error.message.includes("already been paid")) throw new AlexaUserError("Essa conta já está paga.");
        throw error;
      }
      return `Paguei ${action.title} e registrei a despesa no extrato.`;
    }
    case "create-task": {
      const { error } = await supabase.from("household_tasks").insert({
        household_id: householdId,
        title: action.title,
        description: "",
        due_date: action.dueDate,
        status: "pending",
        assigned_profile_id: action.assignedProfileId,
        created_by_profile_id: action.createdByProfileId,
      });
      if (error) throw error;
      return `Criei a tarefa ${action.title}.`;
    }
    case "task-status": {
      const { data: task, error: taskError } = await supabase.from("household_tasks")
        .select("status").eq("id", action.taskId).eq("household_id", householdId).maybeSingle();
      if (taskError) throw taskError;
      if (!task || task.status === action.status) {
        throw new AlexaUserError(action.status === "completed" ? "Essa tarefa já está concluída ou não existe." : "Essa tarefa já está aberta ou não existe.");
      }
      const { data: updatedTask, error } = await supabase.from("household_tasks").update({
        status: action.status,
        completed_at: action.status === "completed" ? new Date().toISOString() : null,
      }).eq("id", action.taskId).eq("household_id", householdId).eq("status", task.status).select("id").maybeSingle();
      if (error) throw error;
      if (!updatedTask) throw new AlexaUserError("O status dessa tarefa mudou. Consulte a lista e tente novamente.");
      return action.status === "completed" ? `Concluí a tarefa ${action.title}.` : `Reabri a tarefa ${action.title}.`;
    }
    case "add-maintenance": {
      const triggerType = ["dias", "meses", "anos"].includes(action.unit) ? "calendar" : "usage";
      const { error } = await supabase.from("maintenances").insert({
        household_id: householdId,
        title: action.title,
        trigger_type: triggerType,
        current_value: 0,
        target_value: action.target,
        unit_label: action.unit,
        next_due_date: action.nextDueDate,
        estimated_cost: action.estimatedCost,
      });
      if (error) throw error;
      return `Cadastrei a manutenção ${action.title}, a cada ${action.target} ${action.unit}.`;
    }
    case "complete-maintenance": {
      const { error } = await supabase.rpc("alexa_complete_maintenance", {
        target_household_id: householdId,
        target_maintenance_id: action.maintenanceId,
        target_next_due_date: action.nextDueDate,
        include_estimated_cost: action.includeCost,
      });
      if (error) throw error;
      return `Concluí a manutenção ${action.title}${action.includeCost ? " e lancei o custo estimado no financeiro" : ""}.`;
    }
    case "increment-maintenance": {
      const { error } = await supabase.rpc("alexa_increment_maintenance", {
        target_household_id: householdId,
        target_maintenance_id: action.maintenanceId,
        amount_to_add: action.amount,
        expected_unit: action.unit,
      });
      if (error) throw error;
      return `Registrei mais ${action.amount} ${action.unit} em ${action.title}.`;
    }
    case "add-profile": {
      const { error } = await supabase.from("family_profiles").insert({ household_id: householdId, name: action.name });
      if (error) throw error;
      return `Criei o perfil ${action.name}.`;
    }
    case "rename-profile": {
      const { data, error } = await supabase.from("family_profiles").update({ name: action.newName })
        .eq("id", action.profileId).eq("household_id", householdId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new AlexaUserError("Esse perfil não existe mais.");
      return `Renomeei o perfil ${action.oldName} para ${action.newName}.`;
    }
  }
}

async function getInventory(context: SkillContext) {
  const { data, error } = await context.supabase.from("inventory_items")
    .select("id,name,quantity,min_quantity,unit")
    .eq("household_id", context.householdId).order("name").limit(500);
  if (error) throw error;
  return (data ?? []) as InventoryItem[];
}

async function inventoryForCommand(context: SkillContext, query: string) {
  return findByName(await getInventory(context), query, "esse item da despensa");
}

async function pendingBills(context: SkillContext, profileId?: string) {
  let query = context.supabase.from("bills")
    .select("id,title,amount,due_date,paid,profile_id")
    .eq("household_id", context.householdId).eq("paid", false).order("due_date").limit(200);
  if (profileId) query = query.eq("profile_id", profileId);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

async function billForCommand(context: SkillContext, query: string) {
  const bills = await pendingBills(context);
  return findByName(bills, query, "essa conta pendente");
}

async function taskForCommand(context: SkillContext, query: string, status: "pending" | "completed") {
  const { data, error } = await context.supabase.from("household_tasks")
    .select("id,title,status,due_date,assigned_profile_id,created_by_profile_id")
    .eq("household_id", context.householdId).eq("status", status).order("due_date").limit(300);
  if (error) throw error;
  return findByName(data ?? [], query, "essa tarefa");
}

async function maintenanceForCommand(context: SkillContext, query: string) {
  const { data, error } = await context.supabase.from("maintenances")
    .select("id,title,trigger_type,current_value,target_value,unit_label,next_due_date,estimated_cost")
    .eq("household_id", context.householdId).order("next_due_date").limit(300);
  if (error) throw error;
  return findByName(data ?? [], query, "essa manutenção");
}

async function financeSummary(context: SkillContext, profileId: string | null) {
  const monthStart = `${localDate().slice(0, 7)}-01`;
  let transactionQuery = context.supabase.from("transactions").select("amount,type")
    .eq("household_id", context.householdId).gte("date", monthStart).limit(500);
  let billQuery = context.supabase.from("bills").select("id,amount,paid")
    .eq("household_id", context.householdId).eq("paid", false).limit(500);
  if (profileId) {
    transactionQuery = transactionQuery.eq("profile_id", profileId);
    billQuery = billQuery.eq("profile_id", profileId);
  }
  const [{ data: transactions, error: transactionError }, { data: bills, error: billError }] = await Promise.all([transactionQuery, billQuery]);
  if (transactionError) throw transactionError;
  if (billError) throw billError;
  const income = (transactions ?? []).reduce((total, item) => item.type === "income" ? total + Number(item.amount) : total, 0);
  const expenses = (transactions ?? []).reduce((total, item) => item.type === "expense" ? total + Number(item.amount) : total, 0);
  const dueTotal = (bills ?? []).reduce((total, item) => total + Number(item.amount), 0);
  return `Este mês, entradas de ${moneySpeech(income)}, despesas de ${moneySpeech(expenses)} e saldo de ${moneySpeech(income - expenses)}. Há ${(bills ?? []).length} conta${(bills ?? []).length === 1 ? "" : "s"} pendente${(bills ?? []).length === 1 ? "" : "s"}, somando ${moneySpeech(dueTotal)}.`;
}

async function listBills(context: SkillContext, profileId?: string) {
  const bills = await pendingBills(context, profileId);
  return formatList(
    bills.slice(0, 5).map((bill) => `${bill.title}, ${moneySpeech(Number(bill.amount))}, vence ${dateSpeech(bill.due_date)}`),
    "Não há contas pendentes.",
  );
}

function listInventoryItems(items: InventoryItem[], shoppingOnly: boolean) {
  const matching = shoppingOnly
    ? items.filter((item) => Number(item.quantity) <= Number(item.min_quantity))
    : items;
  return formatList(
    matching.slice(0, 5).map((item) => `${item.name}, ${item.quantity} ${item.unit}${shoppingOnly ? "" : `, mínimo ${item.min_quantity}`}`),
    shoppingOnly ? "A lista de compras está vazia." : "A despensa ainda não tem itens cadastrados.",
  );
}

async function listTasks(context: SkillContext) {
  const { data, error } = await context.supabase.from("household_tasks")
    .select("title,due_date,assigned_profile_id")
    .eq("household_id", context.householdId).eq("status", "pending").order("due_date").limit(200);
  if (error) throw error;
  const tasks = data ?? [];
  const descriptions = tasks.slice(0, 5).map((task) => {
    const assigned = context.profiles.find((profile) => profile.id === task.assigned_profile_id)?.name;
    return `${task.title}${assigned ? `, responsável ${assigned}` : ""}${task.due_date ? `, prazo ${dateSpeech(task.due_date)}` : ""}`;
  });
  return formatList(descriptions, "Não há tarefas pendentes.");
}

async function listMaintenances(context: SkillContext) {
  const { data, error } = await context.supabase.from("maintenances")
    .select("title,current_value,target_value,unit_label,next_due_date")
    .eq("household_id", context.householdId).order("next_due_date").limit(200);
  if (error) throw error;
  const entries = (data ?? []).slice(0, 5).map((item) =>
    `${item.title}, ${item.current_value} de ${item.target_value} ${item.unit_label}${item.next_due_date ? `, próxima em ${dateSpeech(item.next_due_date)}` : ""}`);
  return formatList(entries, "Não há manutenções cadastradas.");
}

function stripTaskProfile(text: string, profiles: FamilyProfile[], role: "creator" | "assignee") {
  const extracted = extractTaskProfile(text, profiles, role);
  return { text: extracted.text, profile: extracted.profile };
}

async function processIntent(context: SkillContext, envelope: AlexaEnvelope) {
  const request = envelope.request;
  const state = readSessionState(envelope.session?.attributes);
  if (!request?.type) {
    return response("Até logo.", {}, false);
  }
  if (request.type === "LaunchRequest") {
    return response("LarEmDia. Como posso ajudar?", {}, true);
  }

  const intentName = request.intent?.name ?? "";
  if (intentName === "AMAZON.StopIntent" || intentName === "AMAZON.CancelIntent") {
    return response("Tudo bem. Cancelei a conversa.", {}, false);
  }
  if (intentName === "AMAZON.HelpIntent" || intentName === "AMAZON.FallbackIntent") {
    if (state.pendingAction) return response("Estou aguardando sua confirmação. Diga sim para gravar a alteração ou não para cancelar.", state, true);
    if (state.inventoryDraft) return response("Diga o nome do item, por exemplo: produto sabão líquido.", state, true);
    if (state.inventoryAdjustmentDraft) return response("Diga o nome do item da despensa, por exemplo: item sabão líquido.", state, true);
    if (state.transactionDraft) return response("Diga a descrição, por exemplo: descrição almoço.", state, true);
    if (state.maintenanceDraft) return response("Diga o nome da manutenção, por exemplo: nome da manutenção filtro de água.", state, true);
    if (state.maintenanceIncrementDraft) return response("Diga qual manutenção atualizar, por exemplo: manutenção filtro do ar.", state, true);
    if (state.taskDraft && !state.taskDraft.createdByProfileId) {
      return response("Quem criou? Diga: criada por [perfil].", state, true);
    }
    if (state.taskDraft && state.taskDraft.assignedProfileId === undefined) {
      return response("Quem fará? Diga: responsável [perfil] ou sem responsável.", state, true);
    }
    if (state.billDraft) {
      if (!state.billDraft.title) return response("Diga o nome da conta, por exemplo: nome da conta luz.", state, true);
      return response("Diga: vence em, seguido da data de vencimento da conta.", state, true);
    }
    return response("Posso ajudar com saldo, despensa, contas, tarefas e manutenção.", {}, true);
  }
  if (intentName === "AMAZON.NoIntent") {
    if (Object.keys(state).length > 0) return response("Cancelei. Nenhum dado foi alterado.");
    return response("Tudo bem. Não havia nenhuma alteração aguardando confirmação.");
  }
  if (intentName === "AMAZON.YesIntent") {
    if (state.taskDraft && !state.pendingAction) {
      return response(
        !state.taskDraft.createdByProfileId
          ? "Quem criou? Diga: criada por [perfil]."
          : state.taskDraft.assignedProfileId === undefined
            ? "Quem fará? Diga: responsável [perfil] ou sem responsável."
            : "A tarefa está pronta para confirmar. Diga sim ou não.",
        state,
        true,
      );
    }
    if (state.billDraft && !state.pendingAction) {
      return response(
        !state.billDraft.title ? "Ainda falta o nome da conta. Diga: nome da conta, seguido do nome." : "Ainda falta a data de vencimento. Diga: vence em, seguido da data.",
        state,
        true,
      );
    }
    if (state.inventoryDraft) return response("Ainda falta o nome do item. Diga: produto, seguido do nome.", state, true);
    if (state.inventoryAdjustmentDraft) return response("Ainda falta o nome do item da despensa.", state, true);
    if (state.transactionDraft) return response("Ainda falta a descrição. Diga: descrição, seguida do motivo.", state, true);
    if (state.maintenanceDraft) return response("Ainda falta o nome da manutenção.", state, true);
    if (state.maintenanceIncrementDraft) return response("Ainda falta dizer qual manutenção atualizar.", state, true);
    if (state.taskDraft) {
      return response(
        !state.taskDraft.createdByProfileId
          ? "Quem criou? Diga: criada por [perfil]."
          : "Quem fará? Diga: responsável [perfil] ou sem responsável.",
        state,
        true,
      );
    }
    if (!state.pendingAction) {
      return response("Não há alteração aguardando confirmação. Diga o que gostaria de fazer.", {}, true);
    }
    try {
      const completed = await executePending(context, state.pendingAction);
      return response(completed);
    } catch (error) {
      if (error instanceof AlexaUserError) return response(error.message);
      console.error("Alexa confirmed action failed", error);
      return response("Não consegui concluir a alteração. Confira os dados e tente novamente.");
    }
  }
  if (state.pendingAction) {
    return response("Há uma alteração aguardando confirmação. Diga sim para gravar, não para cancelar, ou cancelar para sair.", state, true);
  }
  if (state.inventoryDraft && intentName !== "InventoryNameIntent") {
    return response("Diga o nome do item para continuar o cadastro, ou diga cancelar.", state, true);
  }
  if (state.inventoryAdjustmentDraft && intentName !== "InventoryNameIntent") {
    return response("Diga o nome do item da despensa para continuar, ou diga cancelar.", state, true);
  }
  if (state.transactionDraft && intentName !== "TransactionTitleIntent") {
    return response("Diga a descrição da movimentação para continuar, ou diga cancelar.", state, true);
  }
  if (state.maintenanceDraft && intentName !== "MaintenanceTitleIntent") {
    return response("Diga o nome da manutenção para continuar, ou diga cancelar.", state, true);
  }
  if (state.maintenanceIncrementDraft && intentName !== "MaintenanceNameIntent") {
    return response("Diga qual manutenção atualizar, ou diga cancelar.", state, true);
  }
  if (state.taskDraft && !["TaskCreatorIntent", "TaskAssigneeIntent", "NoTaskAssigneeIntent", "TaskDueDateIntent"].includes(intentName)) {
    return response(
      !state.taskDraft.createdByProfileId
        ? "Quem criou? Diga: criada por [perfil]."
        : "Quem fará? Diga: responsável [perfil] ou sem responsável.",
      state,
      true,
    );
  }
  if (state.billDraft && !["BillTitleIntent", "BillDueDateIntent"].includes(intentName)) {
    return response(
      !state.billDraft.title ? "Diga o nome da conta para continuar, ou cancelar." : "Diga a data de vencimento da conta, ou cancelar.",
      state,
      true,
    );
  }

  if (intentName === "AddPantryItemIntent") {
    const name = slot(request.intent, "item");
    if (!name || name.length > 120) return response("Diga o nome do item, por exemplo: adicionar leite.", {}, true);
    return askToConfirm({ kind: "add-pantry-item", name }, `Adicionar ${name} à lista de compras, marcando o estoque como baixo?`);
  }
  if (intentName === "ListInventoryIntent" || intentName === "ListShoppingIntent") {
    return response(listInventoryItems(await getInventory(context), intentName === "ListShoppingIntent"));
  }
  if (intentName === "AddInventoryStockIntent") {
    const quantity = requiredNumber(slot(request.intent, "quantity"), "a quantidade", true);
    const spokenUnit = slot(request.intent, "unit");
    const unit = spokenUnit ? unitValue(spokenUnit) : "un";
    if (!unit) throw new AlexaUserError("Use uma unidade válida: un, litro, mililitro, quilo ou grama.");
    const minimumRaw = slot(request.intent, "minimum");
    const minimum = minimumRaw ? parseNumber(minimumRaw, "o mínimo", true) : 1;
    const categoryRaw = slot(request.intent, "category");
    const category = supportedCategories.find((option) => normalize(option) === normalize(categoryRaw)) ?? "Outros";
    return response("Qual é o nome do item? Diga, por exemplo: produto sabão líquido.", { inventoryDraft: { quantity, minimum, unit, category } }, true);
  }
  if (intentName === "InventoryNameIntent") {
    const name = slot(request.intent, "item");
    if (!name || name.length > 120) throw new AlexaUserError("Diga o nome do item com até 120 caracteres.");
    if (state.inventoryDraft) {
      const { quantity, minimum, unit, category } = state.inventoryDraft;
      const inventory = await getInventory(context);
      const existing = inventory.find((item) => normalize(item.name) === normalize(name));
      if (existing) {
        if (quantity <= 0) throw new AlexaUserError(`${existing.name} já está cadastrado. Diga uma quantidade maior que zero para repor.`);
        const amount = convertQuantity(quantity, unit, existing.unit);
        return askToConfirm(
          { kind: "adjust-inventory", itemId: existing.id, itemName: existing.name, quantity: amount, action: "restock" },
          `${existing.name} já está cadastrado. Repor ${amount} ${existing.unit} no estoque?`,
        );
      }
      return askToConfirm(
        { kind: "create-inventory-item", name, quantity, minimum, unit, category },
        `Cadastrar ${name} com ${quantity} ${unit} em estoque e mínimo de ${minimum} ${unit}, na categoria ${category}?`,
      );
    }
    if (state.inventoryAdjustmentDraft) {
      const item = await inventoryForCommand(context, name);
      const { action, quantity: spokenQuantity, unit: spokenUnit } = state.inventoryAdjustmentDraft;
      const quantity = convertQuantity(spokenQuantity, spokenUnit, item.unit);
      if (quantity <= 0) throw new AlexaUserError("A quantidade deve ser maior que zero.");
      return askToConfirm(
        { kind: "adjust-inventory", itemId: item.id, itemName: item.name, quantity, action },
        `${action === "consume" ? "Registrar consumo de" : "Repor"} ${quantity} ${item.unit} de ${item.name}?`,
      );
    }
    return response("Para continuar, primeiro diga o que quer cadastrar, consumir ou repor.");
  }
  if (intentName === "ConsumeQuantityIntent" || intentName === "RestockQuantityIntent") {
    const quantity = requiredNumber(slot(request.intent, "quantity"), "a quantidade");
    const spokenUnit = slot(request.intent, "unit");
    const unit = spokenUnit ? unitValue(spokenUnit) : "";
    if (spokenUnit && !unit) throw new AlexaUserError("Use uma unidade válida: un, litro, mililitro, quilo ou grama.");
    const action = intentName === "ConsumeQuantityIntent" ? "consume" : "restock";
    return response(
      `De qual item quer ${action === "consume" ? "consumir" : "repor"} ${quantity}${unit ? ` ${unit}` : ""}? Diga: item, seguido do nome.`,
      { inventoryAdjustmentDraft: { action, quantity, unit: unit ?? "" } },
      true,
    );
  }
  if (intentName === "ConsumePantryItemIntent" || intentName === "RestockPantryItemIntent") {
    const query = slot(request.intent, "item");
    if (!query) return response("Diga o nome do item da despensa.", {}, true);
    const item = await inventoryForCommand(context, query);
    const action = intentName === "ConsumePantryItemIntent" ? "consume" : "restock";
    const quantity = action === "consume"
      ? Math.min(inventoryStep(item.unit), Number(item.quantity))
      : inventoryStep(item.unit);
    if (quantity <= 0) throw new AlexaUserError("Esse item está sem estoque. Reabasteça antes de registrar consumo.");
    return askToConfirm(
      { kind: "adjust-inventory", itemId: item.id, itemName: item.name, quantity, action },
      `${action === "consume" ? "Registrar consumo de" : "Repor"} ${quantity} ${item.unit} de ${item.name}?`,
    );
  }
  if (intentName === "RemoveInventoryItemIntent") {
    const item = await inventoryForCommand(context, slot(request.intent, "item"));
    return askToConfirm(
      { kind: "remove-inventory-item", itemId: item.id, itemName: item.name },
      `Excluir ${item.name} e todo o histórico de consumo e reposição? Essa ação não pode ser desfeita.`,
    );
  }
  if (intentName === "FinishPantryPurchaseIntent") {
    const total = requiredNumber(slot(request.intent, "total"), "o total da compra", true);
    const items = await getInventory(context);
    if (!items.some((item) => Number(item.quantity) <= Number(item.min_quantity))) {
      throw new AlexaUserError("Não há itens abaixo do mínimo para finalizar a compra.");
    }
    return askToConfirm(
      { kind: "finish-purchase", total },
      `Finalizar a compra da despensa por ${moneySpeech(total)}, reabastecer todos os itens abaixo do mínimo e lançar a despesa?`,
    );
  }
  if (intentName === "FinanceSummaryIntent") return response(await financeSummary(context, null));
  if (intentName === "ProfileFinanceSummaryIntent") {
    const profileName = slot(request.intent, "profile");
    const profile = findProfile(context.profiles, profileName);
    if (!profile) throw new AlexaUserError("Não encontrei esse perfil. Peça a lista de perfis e tente novamente.");
    return response(`${profile.name}: ${await financeSummary(context, profile.id)}`);
  }
  if (intentName === "ListBillsIntent") return response(await listBills(context));
  if (intentName === "ProfileBillsIntent" || intentName === "ProfileTransactionsIntent") {
    const profile = findProfile(context.profiles, slot(request.intent, "profile"));
    if (!profile) throw new AlexaUserError("Não encontrei esse perfil. Peça a lista de perfis e tente novamente.");
    if (intentName === "ProfileBillsIntent") {
      return response(`${profile.name}: ${await listBills(context, profile.id)}`);
    }
    const { data, error } = await context.supabase.from("transactions")
      .select("title,amount,type,date").eq("household_id", context.householdId)
      .eq("profile_id", profile.id).order("date", { ascending: false }).limit(5);
    if (error) throw error;
    return response(`${profile.name}: ${formatList(
      (data ?? []).map((item) => `${item.type === "income" ? "receita" : "despesa"} ${item.title}, ${moneySpeech(Number(item.amount))}, em ${dateSpeech(item.date)}`),
      "o extrato não tem movimentações.",
    )}`);
  }
  if (intentName === "ListTransactionsIntent") {
    const { data, error } = await context.supabase.from("transactions")
      .select("title,amount,type,date").eq("household_id", context.householdId)
      .order("date", { ascending: false }).limit(5);
    if (error) throw error;
    return response(formatList(
      (data ?? []).map((item) => `${item.type === "income" ? "receita" : "despesa"} ${item.title}, ${moneySpeech(Number(item.amount))}, em ${dateSpeech(item.date)}`),
      "O extrato ainda não tem movimentações.",
    ));
  }
  if (intentName === "AddExpenseIntent" || intentName === "AddIncomeIntent") {
    const amount = requiredNumber(slot(request.intent, "amount"), "o valor");
    const rawDate = slot(request.intent, "date");
    const date = rawDate ? parseDate(rawDate) : localDate();
    if (!date) throw new AlexaUserError("Não entendi a data da movimentação. Diga uma data específica.");
    const type = intentName === "AddExpenseIntent" ? "expense" : "income";
    return response(
      `${type === "expense" ? "Qual foi a despesa" : "Qual foi a receita"}? Diga: descrição almoço.`,
      { transactionDraft: { type, amount, date } },
      true,
    );
  }
  if (intentName === "TransactionTitleIntent") {
    if (!state.transactionDraft) return response("Primeiro informe uma receita ou despesa com o valor.", {}, true);
    const titleWithProfile = slot(request.intent, "title");
    const profileSplit = extractProfileSuffix(titleWithProfile, context.profiles);
    const categorySplit = extractCategorySuffix(profileSplit.text);
    const title = categorySplit.text;
    if (!title || title.length > 120) throw new AlexaUserError("Diga uma descrição com até 120 caracteres.");
    const draft = state.transactionDraft;
    return askToConfirm(
      { kind: "add-transaction", title, amount: draft.amount, type: draft.type, date: draft.date, category: categorySplit.category, profileId: profileSplit.profile?.id ?? null },
      `Registrar ${draft.type === "expense" ? "despesa" : "receita"} ${title}, de ${moneySpeech(draft.amount)}, na categoria ${categorySplit.category}${profileSplit.profile ? ` no perfil ${profileSplit.profile.name}` : " para a família"}?`,
    );
  }
  if (intentName === "AddBillIntent" || intentName === "AddRecurringBillIntent") {
    const amount = requiredNumber(slot(request.intent, "amount"), "o valor");
    const rawDueDate = slot(request.intent, "dueDate");
    const dueDate = rawDueDate ? parseDate(rawDueDate) : null;
    if (rawDueDate && !dueDate) throw new AlexaUserError("Não entendi a data de vencimento.");
    const draft: BillDraft = {
      title: null,
      amount,
      recurring: intentName === "AddRecurringBillIntent",
      category: "Outros",
      profileId: null,
      dueDate,
    };
    return response(`Qual é o nome da conta de ${moneySpeech(amount)}? Diga: nome da conta luz.`, { billDraft: draft }, true);
  }
  if (intentName === "BillTitleIntent") {
    if (!state.billDraft) return response("Primeiro diga para adicionar uma conta e informe o valor.", {}, true);
    const titleWithProfile = slot(request.intent, "title");
    const profileSplit = extractProfileSuffix(titleWithProfile, context.profiles);
    const categorySplit = extractCategorySuffix(profileSplit.text);
    const title = categorySplit.text;
    if (!title || title.length > 120) throw new AlexaUserError("Diga uma descrição válida para a conta.");
    const draft: BillDraft = {
      ...state.billDraft,
      title,
      category: categorySplit.category,
      profileId: profileSplit.profile?.id ?? null,
    };
    if (!draft.dueDate) return response(`Qual é o vencimento de ${title}? Diga: vence em, seguido da data.`, { billDraft: draft }, true);
    return askToConfirm(
      { kind: "add-bill", title, amount: draft.amount, dueDate: draft.dueDate, recurring: draft.recurring, category: draft.category, profileId: draft.profileId },
      `Cadastrar a conta ${title}, de ${moneySpeech(draft.amount)}, vencendo em ${dateSpeech(draft.dueDate)}${draft.recurring ? " como recorrente" : ""}, na categoria ${draft.category}${profileSplit.profile ? ` para ${profileSplit.profile.name}` : " para a família"}?`,
    );
  }
  if (intentName === "BillDueDateIntent") {
    if (!state.billDraft) return response("Primeiro diga para adicionar uma conta, com o valor e o nome.", {}, true);
    const dueDate = parseDate(slot(request.intent, "dueDate"));
    if (!dueDate) return response("Não entendi a data. Diga, por exemplo: vence em 15 de janeiro.", state, true);
    const draft = { ...state.billDraft, dueDate };
    if (!draft.title) return response("Qual é o nome da conta? Diga: nome da conta luz.", { billDraft: draft }, true);
    return askToConfirm(
      { kind: "add-bill", title: draft.title, amount: draft.amount, dueDate, recurring: draft.recurring, category: draft.category, profileId: draft.profileId },
      `Cadastrar a conta ${draft.title}, de ${moneySpeech(draft.amount)}, vencendo em ${dateSpeech(dueDate)}${draft.recurring ? " como recorrente" : ""}, na categoria ${draft.category}?`,
    );
  }
  if (intentName === "PayBillIntent") {
    const bill = await billForCommand(context, slot(request.intent, "bill"));
    return askToConfirm(
      { kind: "pay-bill", billId: bill.id, title: bill.title },
      `Pagar a conta ${bill.title}, de ${moneySpeech(Number(bill.amount))}? Isso também registra uma despesa no extrato.`,
    );
  }
  if (intentName === "ListTasksIntent") return response(await listTasks(context));
  if (intentName === "AddTaskIntent") {
    let title = slot(request.intent, "title");
    const creator = stripTaskProfile(title, context.profiles, "creator");
    title = creator.text;
    const assignee = stripTaskProfile(title, context.profiles, "assignee");
    title = assignee.text;
    if (!title || title.length > 120) throw new AlexaUserError("Diga o nome da tarefa com até 120 caracteres.");
    if (context.profiles.length === 0) throw new AlexaUserError("Crie um perfil familiar no LarEmDia antes de cadastrar tarefas por voz.");
    const draft: TaskDraft = {
      title,
      dueDate: null,
      ...(creator.profile ? { createdByProfileId: creator.profile.id } : {}),
      ...(assignee.profile ? { assignedProfileId: assignee.profile.id } : {}),
    };
    return createPendingTask(context, draft, state);
  }
  if (intentName === "TaskDueDateIntent") {
    if (!state.taskDraft) return response("Primeiro peça para criar uma tarefa; depois diga: prazo em, seguido da data.", {}, true);
    const dueDate = parseDate(slot(request.intent, "dueDate"));
    if (!dueDate) return response("Não entendi o prazo. Diga uma data específica.", state, true);
    return createPendingTask(context, { ...state.taskDraft, dueDate }, state);
  }
  if (intentName === "TaskCreatorIntent") {
    if (!state.taskDraft) return response("Primeiro peça para criar uma tarefa.", {}, true);
    const profile = findProfile(context.profiles, slot(request.intent, "profile"));
    if (!profile) throw new AlexaUserError(`Não encontrei esse perfil. Diga um destes nomes: ${context.profiles.map((item) => item.name).join(", ")}.`);
    return createPendingTask(context, { ...state.taskDraft, createdByProfileId: profile.id }, state);
  }
  if (intentName === "TaskAssigneeIntent") {
    if (!state.taskDraft) return response("Primeiro diga: criar tarefa [nome].", {}, true);
    const profile = findProfile(context.profiles, slot(request.intent, "profile"));
    if (!profile) throw new AlexaUserError(`Não encontrei esse perfil. Diga um destes nomes: ${context.profiles.map((item) => item.name).join(", ")}.`);
    return createPendingTask(context, { ...state.taskDraft, assignedProfileId: profile.id }, state);
  }
  if (intentName === "NoTaskAssigneeIntent") {
    if (!state.taskDraft) return response("Primeiro diga: criar tarefa [nome].", {}, true);
    return createPendingTask(context, { ...state.taskDraft, assignedProfileId: null }, state);
  }
  if (intentName === "CompleteTaskIntent" || intentName === "ReopenTaskIntent") {
    const completed = intentName === "CompleteTaskIntent";
    const task = await taskForCommand(context, slot(request.intent, "task"), completed ? "pending" : "completed");
    return askToConfirm(
      { kind: "task-status", taskId: task.id, title: task.title, status: completed ? "completed" : "pending" },
      `${completed ? "Concluir" : "Reabrir"} a tarefa ${task.title}?`,
    );
  }
  if (intentName === "ListMaintenanceIntent") return response(await listMaintenances(context));
  if (intentName === "AddMaintenanceIntent") {
    const target = requiredNumber(slot(request.intent, "target"), "o intervalo");
    if (target > 10000) throw new AlexaUserError("Use um intervalo de até 10.000 para a manutenção.");
    const unit = maintenanceUnitValue(slot(request.intent, "maintenanceUnit"));
    if (!unit) throw new AlexaUserError("Use dias, meses, anos, horas ou ciclos.");
    if (["dias", "meses", "anos", "ciclos"].includes(unit) && !Number.isInteger(target)) {
      throw new AlexaUserError(`O intervalo em ${unit} deve ser um número inteiro.`);
    }
    const rawEstimatedCost = slot(request.intent, "estimatedCost");
    const estimatedCost = rawEstimatedCost ? parseNumber(rawEstimatedCost, "o custo estimado", true) : null;
    return response(
      `Qual manutenção quer cadastrar com intervalo de ${target} ${unit}? Diga: nome da manutenção filtro de água.`,
      { maintenanceDraft: { target, unit, estimatedCost } },
      true,
    );
  }
  if (intentName === "MaintenanceTitleIntent") {
    if (!state.maintenanceDraft) return response("Primeiro informe o intervalo da manutenção.", {}, true);
    const title = slot(request.intent, "title");
    if (!title || title.length > 120) throw new AlexaUserError("Diga o nome da manutenção com até 120 caracteres.");
    const { target, unit, estimatedCost } = state.maintenanceDraft;
    const isCalendar = ["dias", "meses", "anos"].includes(unit);
    const nextDueDate = isCalendar ? calculateNextCalendarDueDate(new Date(`${localDate()}T12:00:00`), target, unit) : null;
    return askToConfirm(
      { kind: "add-maintenance", title, target, unit, nextDueDate, estimatedCost },
      `Cadastrar ${title} a cada ${target} ${unit}${nextDueDate ? `, com próxima data em ${dateSpeech(nextDueDate)}` : ""}${estimatedCost ? ` e custo estimado de ${moneySpeech(estimatedCost)}` : ""}?`,
    );
  }
  if (intentName === "CompleteMaintenanceIntent" || intentName === "CompleteMaintenanceWithCostIntent") {
    const maintenance = await maintenanceForCommand(context, slot(request.intent, "maintenance"));
    const maintenanceUnit = maintenanceUnitValue(maintenance.unit_label);
    if (!maintenanceUnit) throw new AlexaUserError("A unidade dessa manutenção precisa ser corrigida no app.");
    const nextDueDate = maintenance.trigger_type === "calendar"
      ? calculateNextCalendarDueDate(new Date(`${localDate()}T12:00:00`), Number(maintenance.target_value), maintenanceUnit)
      : null;
    const includeCost = intentName === "CompleteMaintenanceWithCostIntent";
    if (includeCost && !(Number(maintenance.estimated_cost) > 0)) {
      throw new AlexaUserError("Essa manutenção não tem custo estimado cadastrado; conclua sem lançar custo ou preencha o valor no app.");
    }
    return askToConfirm(
      { kind: "complete-maintenance", maintenanceId: maintenance.id, title: maintenance.title, nextDueDate, includeCost },
      `Concluir ${maintenance.title}${includeCost ? ` e lançar ${moneySpeech(Number(maintenance.estimated_cost))} como despesa` : " sem lançar custo"}?`,
    );
  }
  if (intentName === "IncrementMaintenanceIntent") {
    const amount = requiredNumber(slot(request.intent, "amount"), "a quantidade");
    const unit = maintenanceUnitValue(slot(request.intent, "maintenanceUnit"));
    if (!unit) throw new AlexaUserError("Diga uma unidade válida: horas ou ciclos.");
    return response(
      `Qual manutenção atualizar com ${amount} ${unit}? Diga: manutenção filtro do ar.`,
      { maintenanceIncrementDraft: { amount, unit } },
      true,
    );
  }
  if (intentName === "MaintenanceNameIntent") {
    if (!state.maintenanceIncrementDraft) return response("Primeiro informe a quantidade e unidade de uso.", {}, true);
    const maintenance = await maintenanceForCommand(context, slot(request.intent, "maintenance"));
    const existingUnit = maintenanceUnitValue(maintenance.unit_label);
    if (!existingUnit) throw new AlexaUserError("A unidade dessa manutenção precisa ser corrigida no app.");
    const { amount, unit } = state.maintenanceIncrementDraft;
    if (maintenance.trigger_type !== "usage" || unit !== existingUnit) {
      throw new AlexaUserError(`Essa manutenção é controlada por ${maintenance.unit_label}.`);
    }
    return askToConfirm(
      { kind: "increment-maintenance", maintenanceId: maintenance.id, title: maintenance.title, amount, unit },
      `Adicionar ${amount} ${unit} ao uso de ${maintenance.title}?`,
    );
  }
  if (intentName === "AskAIIntent") {
    const question = slot(request.intent, "question");
    if (!question) throw new AlexaUserError("Diga qual pergunta quer fazer à Inteligência LarEmDia.");
    if (!process.env.GEMINI_API_KEY) throw new AlexaUserError("A Inteligência LarEmDia precisa da chave GEMINI_API_KEY configurada no servidor.");
    const insight = await generateHouseholdInsight(context.supabase, context.householdId, question);
    const plainText = insight.content.replace(/[#*_`]/g, "").replace(/^\s*[-•]\s*/gm, "").replace(/\s+/g, " ").trim();
    const spoken = plainText.length > 650 ? `${plainText.slice(0, 640).replace(/\s+\S*$/, "")}. Para ouvir o restante, confira a resposta no app.` : plainText;
    return response(`Pergunta: ${insight.question}. ${spoken}`);
  }
  if (intentName === "ListProfilesIntent") {
    return response(formatList(context.profiles.map((profile) => profile.name), "Ainda não há perfis cadastrados."));
  }
  if (intentName === "AddProfileIntent") {
    const name = slot(request.intent, "name");
    if (!name || name.length > 50) throw new AlexaUserError("Diga o nome do perfil, com até 50 caracteres.");
    return askToConfirm({ kind: "add-profile", name }, `Criar o perfil ${name}?`);
  }
  if (intentName === "RenameProfileIntent") {
    const requestText = slot(request.intent, "request");
    const divider = requestText.toLocaleLowerCase("pt-BR").lastIndexOf(" para ");
    if (divider < 1) throw new AlexaUserError("Diga: renomear perfil nome atual para nome novo.");
    const oldName = requestText.slice(0, divider).replace(/^perfil\s+/i, "").trim();
    const newName = requestText.slice(divider + 6).trim();
    const profile = findProfile(context.profiles, oldName);
    if (!profile) throw new AlexaUserError("Não encontrei o perfil que deseja renomear.");
    if (!newName || newName.length > 50) throw new AlexaUserError("O novo nome deve ter até 50 caracteres.");
    return askToConfirm(
      { kind: "rename-profile", profileId: profile.id, oldName: profile.name, newName },
      `Renomear o perfil ${profile.name} para ${newName}?`,
    );
  }
  if (intentName === "HomeSummaryIntent") {
    const [finance, items, tasks, maintenances] = await Promise.all([
      financeSummary(context, null),
      getInventory(context),
      context.supabase.from("household_tasks").select("id").eq("household_id", context.householdId).eq("status", "pending"),
      context.supabase.from("maintenances").select("id,next_due_date").eq("household_id", context.householdId).order("next_due_date").limit(20),
    ]);
    if (tasks.error) throw tasks.error;
    if (maintenances.error) throw maintenances.error;
    const lowStock = items.filter((item) => Number(item.quantity) <= Number(item.min_quantity)).length;
    const overdueMaintenances = (maintenances.data ?? []).filter((item) => item.next_due_date && item.next_due_date < localDate()).length;
    return response(`${finance} Há ${lowStock} item${lowStock === 1 ? "" : "s"} para repor, ${(tasks.data ?? []).length} tarefa${(tasks.data ?? []).length === 1 ? "" : "s"} pendente${(tasks.data ?? []).length === 1 ? "" : "s"} e ${overdueMaintenances} manutenção${overdueMaintenances === 1 ? "" : "ões"} vencida${overdueMaintenances === 1 ? "" : "s"}.`);
  }
  return response("Não reconheci esse pedido. Diga ajuda para ouvir alguns exemplos.", {}, true);
}

export async function handleAlexaSkillRequest(supabase: SupabaseClient, envelope: AlexaEnvelope) {
  const requestType = envelope.request?.type;
  if (requestType === "SessionEndedRequest") {
    return { version: "1.0", response: { shouldEndSession: true } };
  }
  try {
    const context = await getHouseholdContext(supabase);
    return await processIntent(context, envelope);
  } catch (error) {
    if (error instanceof AlexaUserError) {
      const state = readSessionState(envelope.session?.attributes);
      const hasActiveFlow = Boolean(
        state.pendingAction || state.taskDraft || state.billDraft || state.inventoryDraft ||
        state.inventoryAdjustmentDraft || state.transactionDraft || state.maintenanceDraft ||
        state.maintenanceIncrementDraft,
      );
      return response(error.message, state, hasActiveFlow ? true : undefined);
    }
    console.error("Alexa skill request failed", error);
    return response("Não consegui concluir esse pedido. Confira a configuração do LarEmDia e tente novamente.");
  }
}
