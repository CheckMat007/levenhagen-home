"use client";

import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  BookOpen,
  BrainCircuit,
  Camera,
  CalendarDays,
  Check,
  CircleDollarSign,
  Clock3,
  ExternalLink,
  House,
  Lightbulb,
  LoaderCircle,
  ListChecks,
  LogOut,
  Minus,
  Pencil,
  Plus,
  Power,
  Refrigerator,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Trash2,
  Wallet,
  Wifi,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  getSefazAmQrDetails,
  receiptCategories,
  receiptUnits,
  type ReceiptCategory,
  type ReceiptExtraction,
  type ReceiptLineExtraction,
  type ReceiptUnit,
} from "@/lib/receipt-import";
import { getInventoryForecast, getUpcomingRestockForecast } from "@/lib/inventory-forecast";
import {
  calculateNextCalendarDueDate,
  defaultMaintenanceTarget,
  formatMaintenanceValue,
  maintenanceUnitsByType,
  type MaintenanceTriggerType,
  type MaintenanceUnit,
} from "@/lib/maintenance-units";
import { getSmartSwitches } from "@/lib/smart-device-status";

type Tab = "home" | "finance" | "pantry" | "tasks" | "maintenance" | "smart";
type InventoryItem = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  min_quantity: number;
  unit: string;
  avg_days_per_unit: number | null;
  last_bought_price: number | null;
};
type Bill = {
  id: string;
  title: string;
  amount: number;
  due_date: string;
  paid: boolean;
  category: string;
  profile_id: string | null;
};
type FamilyProfile = { id: string; name: string };
type Transaction = {
  id: string;
  title: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  date: string;
  profile_id: string | null;
};
type Maintenance = {
  id: string;
  title: string;
  trigger_type: MaintenanceTriggerType;
  current_value: number;
  target_value: number;
  unit_label: MaintenanceUnit;
  next_due_date: string | null;
  estimated_cost: number | null;
};
type HouseholdTask = {
  id: string;
  title: string;
  description: string;
  due_date: string | null;
  status: "pending" | "completed";
  assigned_profile_id: string | null;
  created_by_profile_id: string;
  created_at: string;
  completed_at: string | null;
};
type SmartEvent = {
  id: string;
  source: string;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};
type SmartDevice = {
  id: string;
  provider: string;
  name: string;
  device_category: string | null;
  online: boolean | null;
  state: { code?: string; value?: unknown }[];
  last_synced_at: string | null;
};
type ReceiptDraftLine = ReceiptLineExtraction & {
  inventoryItemId: string | null;
  newItemName: string;
  stockQuantity: number;
  stockUnit: ReceiptUnit;
};
type ReceiptDraft = Omit<ReceiptExtraction, "items"> & {
  idempotencyKey: string;
  sefazUrl: string | null;
  qrDecodeFailed: boolean;
  items: ReceiptDraftLine[];
};
type Modal = "transaction" | "bill" | "inventory" | "task" | "maintenance" | "profile" | "settings" | null;

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const inventoryUnits = ["un", "L", "ml", "Kg", "g"] as const;
const inventoryCategories = ["Alimentos", "Temperos", "Bebidas", "Limpeza", "Lavanderia", "Higiene pessoal", "Pet", "Outros"] as const;
const stockAdjustmentAmounts: Record<(typeof inventoryUnits)[number], number> = {
  un: 1,
  L: 0.1,
  ml: 50,
  Kg: 0.1,
  g: 10,
};
const stockAdjustmentAmount = (unit: string) => {
  const supportedUnit = inventoryUnits.find((option) => option === unit);
  return supportedUnit ? stockAdjustmentAmounts[supportedUnit] : 1;
};
const dateLabel = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
const dateTimeLabel = (date: string) => new Date(date).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const normalizeSearchValue = (value: string) => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("pt-BR")
  .trim();
const navItems: { id: Tab; label: string; mobileLabel: string; icon: typeof House }[] = [
  { id: "home", label: "Início", mobileLabel: "Início", icon: House },
  { id: "finance", label: "Financeiro", mobileLabel: "Finanças", icon: Wallet },
  { id: "pantry", label: "Despensa", mobileLabel: "Despensa", icon: Refrigerator },
  { id: "tasks", label: "Tarefas", mobileLabel: "Tarefas", icon: ListChecks },
  { id: "maintenance", label: "Manutenção", mobileLabel: "Manut.", icon: Wrench },
  { id: "smart", label: "Casa", mobileLabel: "Casa", icon: Wifi },
];

export default function HomePage() {
  const [supabase, setSupabase] = useState<ReturnType<typeof createClient> | null>(null);
  const [setupError, setSetupError] = useState("");
  const [tab, setTab] = useState<Tab>("home");
  const [financeView, setFinanceView] = useState<"bills" | "statement">("bills");
  const [pantryView, setPantryView] = useState<"stock" | "shopping">("stock");
  const [pantrySearch, setPantrySearch] = useState("");
  const [pantryCategoryFilter, setPantryCategoryFilter] = useState("all");
  const [pantryStockFilter, setPantryStockFilter] = useState<"all" | "low" | "available">("all");
  const [pantrySort, setPantrySort] = useState<"name" | "category" | "quantity-asc" | "quantity-desc">("name");
  const [householdId, setHouseholdId] = useState("");
  const [householdName, setHouseholdName] = useState("Minha família");
  const [userEmail, setUserEmail] = useState("");
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [tasks, setTasks] = useState<HouseholdTask[]>([]);
  const [profiles, setProfiles] = useState<FamilyProfile[]>([]);
  const [financeProfileFilter, setFinanceProfileFilter] = useState("family");
  const [taskStatusFilter, setTaskStatusFilter] = useState<"pending" | "completed">("pending");
  const [maintenances, setMaintenances] = useState<Maintenance[]>([]);
  const [events, setEvents] = useState<SmartEvent[]>([]);
  const [smartDevices, setSmartDevices] = useState<SmartDevice[]>([]);
  const [insights, setInsights] = useState<{ id: string; question: string | null; content: string; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [taskCreatorProfileId, setTaskCreatorProfileId] = useState("");
  const [inventoryUnit, setInventoryUnit] = useState<(typeof inventoryUnits)[number]>("un");
  const [maintenanceTriggerType, setMaintenanceTriggerType] = useState<MaintenanceTriggerType>("calendar");
  const [maintenanceUnit, setMaintenanceUnit] = useState<MaintenanceUnit>("dias");
  const [maintenanceTarget, setMaintenanceTarget] = useState(String(defaultMaintenanceTarget("dias")));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState("");
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>("default");
  const [receiptDraft, setReceiptDraft] = useState<ReceiptDraft | null>(null);
  const [receiptImportBusy, setReceiptImportBusy] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      setSupabase(createClient());
    } catch (caught) {
      setSetupError(caught instanceof Error ? caught.message : "Configure o Supabase para continuar.");
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    setPushSupported(true);
    setPushPermission(Notification.permission);
    let active = true;
    void navigator.serviceWorker.register("/sw.js")
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (active) setPushSubscribed(Boolean(subscription));
      })
      .catch(() => {
        if (active) setPushSupported(false);
      });
    return () => { active = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        window.location.replace("/login");
        return;
      }
      setUserEmail(user.email ?? "");
      const { data: membership, error: memberError } = await supabase
        .from("household_members").select("household_id").eq("user_id", user.id).limit(1).maybeSingle();
      if (memberError) throw memberError;
      if (!membership) throw new Error("Sua conta ainda não está vinculada a uma família. Saia e entre novamente.");
      const id = membership.household_id as string;
      setHouseholdId(id);

      const [
        { data: household, error: householdError },
        { data: inventoryData, error: inventoryError },
        { data: billsData, error: billsError },
        { data: transactionsData, error: transactionsError },
        { data: tasksData, error: tasksError },
        { data: profilesData, error: profilesError },
        { data: maintenanceData, error: maintenanceError },
        { data: eventsData, error: eventsError },
        { data: devicesData, error: devicesError },
        { data: insightsData, error: insightsError },
      ] = await Promise.all([
        supabase.from("households").select("name").eq("id", id).single(),
        supabase.from("inventory_items").select("*").eq("household_id", id).order("name"),
        supabase.from("bills").select("*").eq("household_id", id).order("due_date"),
        supabase.from("transactions").select("*").eq("household_id", id).order("date", { ascending: false }).limit(100),
        supabase.from("household_tasks").select("*").eq("household_id", id).order("created_at", { ascending: false }),
        supabase.from("family_profiles").select("id,name").eq("household_id", id).order("created_at"),
        supabase.from("maintenances").select("*").eq("household_id", id).order("next_due_date"),
        supabase.from("smart_events").select("*").eq("household_id", id).order("created_at", { ascending: false }).limit(30),
        supabase.from("smart_devices").select("*").eq("household_id", id).order("name"),
        supabase.from("ai_insights").select("*").eq("household_id", id).order("created_at", { ascending: false }).limit(5),
      ]);
      if (householdError) throw householdError;
      if (inventoryError) throw inventoryError;
      if (billsError) throw billsError;
      if (transactionsError) throw transactionsError;
      if (tasksError) throw tasksError;
      if (profilesError) throw profilesError;
      if (maintenanceError) throw maintenanceError;
      if (eventsError) throw eventsError;
      if (devicesError) throw devicesError;
      if (insightsError) throw insightsError;
      let resolvedProfiles = (profilesData ?? []) as FamilyProfile[];
      if (resolvedProfiles.length === 0) {
        const { error: seedError } = await supabase.from("family_profiles").upsert(
          [{ household_id: id, name: "Eu" }, { household_id: id, name: "Esposa" }],
          { onConflict: "household_id,name", ignoreDuplicates: true },
        );
        if (seedError) throw seedError;
        const { data: seededProfiles, error: seededProfilesError } = await supabase
          .from("family_profiles").select("id,name").eq("household_id", id).order("created_at");
        if (seededProfilesError) throw seededProfilesError;
        resolvedProfiles = (seededProfiles ?? []) as FamilyProfile[];
      }
      setHouseholdName(household.name);
      setInventory((inventoryData ?? []) as InventoryItem[]);
      setBills((billsData ?? []) as Bill[]);
      setTransactions((transactionsData ?? []) as Transaction[]);
      setTasks((tasksData ?? []) as HouseholdTask[]);
      setProfiles(resolvedProfiles);
      setMaintenances((maintenanceData ?? []) as Maintenance[]);
      setEvents((eventsData ?? []) as SmartEvent[]);
      setSmartDevices((devicesData ?? []) as SmartDevice[]);
      setInsights((insightsData ?? []) as typeof insights);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível carregar os dados da casa.");
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!supabase || !householdId) return;
    const channel = supabase.channel(`household-live-${householdId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_items", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "bills", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "maintenances", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "smart_devices", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "family_profiles", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "household_tasks", filter: `household_id=eq.${householdId}` }, () => void refresh())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, householdId, refresh]);

  const totals = useMemo(() => {
    const month = new Date().toISOString().slice(0, 7);
    const monthEntries = transactions.filter((item) => item.date.startsWith(month));
    const income = monthEntries.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
    const expenses = monthEntries.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
    return { income, expenses, balance: income - expenses };
  }, [transactions]);

  const financeTransactions = financeProfileFilter === "family"
    ? transactions
    : transactions.filter((item) => item.profile_id === financeProfileFilter);
  const financeBills = financeProfileFilter === "family"
    ? bills
    : bills.filter((item) => item.profile_id === financeProfileFilter);
  const financeTotals = useMemo(() => {
    const month = new Date().toISOString().slice(0, 7);
    const entries = financeTransactions.filter((item) => item.date.startsWith(month));
    const income = entries.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
    const expenses = entries.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
    return { income, expenses, balance: income - expenses };
  }, [financeTransactions]);
  const financeProfileName = financeProfileFilter === "family"
    ? "Família"
    : profiles.find((profile) => profile.id === financeProfileFilter)?.name ?? "Perfil";

  const lowStock = inventory.filter((item) => Number(item.quantity) <= Number(item.min_quantity));
  const pantryCategories = [...new Set(inventory.map((item) => item.category.trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, "pt-BR"));
  const pantrySearchTerms = normalizeSearchValue(pantrySearch).split(/\s+/).filter(Boolean);
  const filterPantryItems = (items: InventoryItem[], includeStockFilter: boolean) => {
    const filtered = items.filter((item) => {
      const isLowStock = Number(item.quantity) <= Number(item.min_quantity);
      if (pantryCategoryFilter !== "all" && normalizeSearchValue(item.category) !== normalizeSearchValue(pantryCategoryFilter)) return false;
      if (includeStockFilter && pantryStockFilter === "low" && !isLowStock) return false;
      if (includeStockFilter && pantryStockFilter === "available" && isLowStock) return false;
      const searchableText = normalizeSearchValue([
        item.name,
        item.category,
        item.unit,
        `${item.quantity} ${item.unit}`,
        `mínimo ${item.min_quantity}`,
        isLowStock ? "estoque baixo repor comprar acabando" : "estoque adequado disponível suficiente",
      ].join(" "));
      return pantrySearchTerms.every((term) => searchableText.includes(term));
    });

    return filtered.sort((left, right) => {
      if (pantrySort === "category") {
        return left.category.localeCompare(right.category, "pt-BR") || left.name.localeCompare(right.name, "pt-BR");
      }
      if (pantrySort === "quantity-asc") return Number(left.quantity) - Number(right.quantity) || left.name.localeCompare(right.name, "pt-BR");
      if (pantrySort === "quantity-desc") return Number(right.quantity) - Number(left.quantity) || left.name.localeCompare(right.name, "pt-BR");
      return left.name.localeCompare(right.name, "pt-BR");
    });
  };
  const filteredInventory = filterPantryItems(inventory, true);
  const filteredLowStock = filterPantryItems(lowStock, false);
  const hasPantryFilters = Boolean(pantrySearch.trim()) ||
    pantryCategoryFilter !== "all" ||
    pantrySort !== "name" ||
    (pantryView === "stock" && pantryStockFilter !== "all");
  const inventoryForecast = getInventoryForecast(inventory);
  const upcomingRestockForecast = getUpcomingRestockForecast(inventory).slice(0, 4);
  const inventoryForecastById = new Map(inventoryForecast.map((item) => [item.id, item]));
  const visibleTasks = tasks
    .filter((task) => task.status === taskStatusFilter)
    .sort((left, right) => {
      const dueDateOrder = (left.due_date ?? "9999-12-31").localeCompare(right.due_date ?? "9999-12-31");
      return dueDateOrder || right.created_at.localeCompare(left.created_at);
    });
  const pendingTasks = tasks.filter((task) => task.status === "pending");
  const upcomingTasks = [...pendingTasks]
    .sort((left, right) => (left.due_date ?? "9999-12-31").localeCompare(right.due_date ?? "9999-12-31"))
    .slice(0, 3);
  const unassignedTasks = pendingTasks.filter((task) => !task.assigned_profile_id);
  const pendingBills = bills.filter((bill) => !bill.paid);
  const devicesWithSwitches = smartDevices
    .map((device) => ({ device, switches: getSmartSwitches(device.state ?? []) }))
    .filter(({ switches }) => switches.length > 0);
  const devicesWithoutSwitches = smartDevices
    .filter((device) => getSmartSwitches(device.state ?? []).length === 0);

  function openMaintenanceModal() {
    setMaintenanceTriggerType("calendar");
    setMaintenanceUnit("dias");
    setMaintenanceTarget(String(defaultMaintenanceTarget("dias")));
    setModal("maintenance");
  }

  function openTaskModal() {
    const creatorProfileId = profiles.some((profile) => profile.id === financeProfileFilter)
      ? financeProfileFilter
      : profiles[0]?.id ?? "";
    setTaskCreatorProfileId(creatorProfileId);
    setModal("task");
  }

  function changeMaintenanceType(value: string) {
    if (value !== "calendar" && value !== "usage") return;
    const unit = value === "calendar" ? "dias" : "horas";
    setMaintenanceTriggerType(value);
    setMaintenanceUnit(unit);
    setMaintenanceTarget(String(defaultMaintenanceTarget(unit)));
  }

  function changeMaintenanceUnit(value: string) {
    const unit = maintenanceUnitsByType[maintenanceTriggerType].find((option) => option === value);
    if (!unit) return;
    setMaintenanceUnit(unit);
    setMaintenanceTarget(String(defaultMaintenanceTarget(unit)));
  }

  function showNotice(text: string) {
    setNotice(text);
    window.setTimeout(() => setNotice(""), 3000);
  }

  async function runAction(action: () => Promise<void>, success?: string) {
    setError("");
    setBusy(true);
    try {
      await action();
      await refresh();
      if (success) showNotice(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "A ação não foi concluída.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !householdId) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const amount = Number(form.get("amount"));
    const rawProfileId = String(form.get("profile_id") ?? "family");
    const profileId = rawProfileId === "family" ? null : rawProfileId;
    await runAction(async () => {
      if (modal === "profile") {
        const name = String(form.get("name") ?? "").trim();
        if (editingProfileId) {
          const { error: updateError } = await supabase.from("family_profiles")
            .update({ name })
            .eq("id", editingProfileId)
            .eq("household_id", householdId);
          if (updateError) throw updateError;
        } else {
          const { error: insertError } = await supabase.from("family_profiles").insert({
            household_id: householdId,
            name,
          });
          if (insertError) throw insertError;
        }
        setEditingProfileId(null);
      } else if (modal === "transaction") {
        const type = String(form.get("type"));
        const { error: insertError } = await supabase.from("transactions").insert({
          household_id: householdId,
          title,
          amount,
          type,
          category: String(form.get("category") ?? "Outros"),
          date: String(form.get("date") || new Date().toISOString().slice(0, 10)),
          profile_id: profileId,
        });
        if (insertError) throw insertError;
      } else if (modal === "bill") {
        const { error: insertError } = await supabase.from("bills").insert({
          household_id: householdId,
          title,
          amount,
          category: String(form.get("category") ?? "Outros"),
          due_date: String(form.get("due_date")),
          recurring: form.get("recurring") === "on",
          profile_id: profileId,
        });
        if (insertError) throw insertError;
      } else if (modal === "inventory") {
        const { error: insertError } = await supabase.from("inventory_items").insert({
          household_id: householdId,
          name: title,
          category: String(form.get("category") ?? "Outros"),
          quantity: Number(form.get("quantity")),
          min_quantity: Number(form.get("min_quantity")),
          unit: String(form.get("unit") || "un"),
        });
        if (insertError) throw insertError;
      } else if (modal === "maintenance") {
        const triggerType = String(form.get("trigger_type"));
        const target = Number(form.get("target_value"));
        const { error: insertError } = await supabase.from("maintenances").insert({
          household_id: householdId,
          title,
          trigger_type: triggerType,
          current_value: 0,
          target_value: target,
          unit_label: String(form.get("unit_label") || (triggerType === "calendar" ? "dias" : "horas")),
          next_due_date: triggerType === "calendar" ? String(form.get("next_due_date")) : null,
          estimated_cost: Number(form.get("estimated_cost")) || null,
        });
        if (insertError) throw insertError;
      } else if (modal === "task") {
        const creatorProfileId = String(form.get("created_by_profile_id") ?? "");
        const rawAssigneeId = String(form.get("assigned_profile_id") ?? "none");
        if (!creatorProfileId) throw new Error("Escolha o perfil que está criando a tarefa.");
        const { error: insertError } = await supabase.from("household_tasks").insert({
          household_id: householdId,
          title,
          description: String(form.get("description") ?? "").trim(),
          due_date: String(form.get("due_date") ?? "") || null,
          status: "pending",
          assigned_profile_id: rawAssigneeId === "none" ? null : rawAssigneeId,
          created_by_profile_id: creatorProfileId,
        });
        if (insertError) throw insertError;
      }
      setModal(null);
    }, "Salvo com sucesso.");
  }

  async function changeStock(item: InventoryItem, action: "consume" | "restock") {
    if (!supabase) return;
    await runAction(async () => {
      const step = stockAdjustmentAmount(item.unit);
      const quantityDelta = action === "consume" ? Math.min(step, Number(item.quantity)) : step;
      const { error: adjustError } = await supabase.rpc("adjust_inventory_stock", {
        target_item_id: item.id,
        quantity_delta: quantityDelta,
        action_type: action,
      });
      if (adjustError) throw adjustError;
    }, action === "consume" ? "Consumo registrado." : "Estoque atualizado.");
  }

  async function deleteInventoryItem(item: InventoryItem) {
    if (!supabase || !householdId) return;
    const confirmed = window.confirm(`Excluir "${item.name}" da despensa? O estoque e o histórico de consumo/reposição deste item também serão excluídos. Essa ação não pode ser desfeita.`);
    if (!confirmed) return;
    await runAction(async () => {
      const { error: deleteError } = await supabase
        .from("inventory_items")
        .delete()
        .eq("id", item.id)
        .eq("household_id", householdId);
      if (deleteError) throw deleteError;
    }, "Item e histórico relacionado excluídos.");
  }

  async function finishPurchase() {
    if (!supabase || lowStock.length === 0) return;
    const rawTotal = window.prompt("Qual foi o valor total da nota? (R$)", "");
    if (rawTotal === null) return;
    const total = Number(rawTotal.replace(",", "."));
    if (!Number.isFinite(total) || total < 0) {
      setError("Informe um valor válido para a compra.");
      return;
    }
    await runAction(async () => {
      const { error: purchaseError } = await supabase.rpc("complete_household_purchase", {
        target_household_id: householdId,
        total_amount: total,
      });
      if (purchaseError) throw purchaseError;
      setPantryView("stock");
    }, "Compra registrada, estoque atualizado e despesa lançada.");
  }

  async function readReceipt(file: File) {
    setError("");
    setReceiptImportBusy(true);
    try {
      const { blob, base64, qrText, qrDecodeFailed } = await prepareReceiptImage(file);
      const qrDetails = qrText ? getSefazAmQrDetails(qrText) : { accessKey: null, url: null };
      const response = await fetch("/api/receipts/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: { mimeType: blob.type, data: base64 },
          accessKey: qrDetails.accessKey,
        }),
      });
      const result = await response.json() as ReceiptExtraction & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Não foi possível ler a nota.");

      const items: ReceiptDraftLine[] = result.items.map((item) => {
        const suggestedItem = inventory.find((inventoryItem) => inventoryItem.id === item.suggestedInventoryId);
        const stockUnit = suggestedItem && receiptUnits.includes(suggestedItem.unit as ReceiptUnit)
          ? suggestedItem.unit as ReceiptUnit
          : item.unit;
        return {
          ...item,
          inventoryItemId: suggestedItem?.id ?? null,
          newItemName: item.description.slice(0, 120),
          stockQuantity: item.quantity,
          stockUnit,
        };
      });
      setReceiptDraft({
        ...result,
        accessKey: qrDetails.accessKey ?? result.accessKey,
        sefazUrl: qrDetails.url,
        qrDecodeFailed,
        idempotencyKey: window.crypto.randomUUID(),
        items,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível ler a foto da nota.");
    } finally {
      setReceiptImportBusy(false);
    }
  }

  function updateReceiptLine(index: number, patch: Partial<ReceiptDraftLine>) {
    setReceiptDraft((current) => current
      ? { ...current, items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) }
      : current);
  }

  async function importReceipt() {
    if (!supabase || !householdId || !receiptDraft) return;
    if (!receiptDraft.items.length || receiptDraft.items.some((item) => (
      !Number.isFinite(item.stockQuantity) || item.stockQuantity <= 0 ||
      (!item.inventoryItemId && !item.newItemName.trim())
    ))) {
      setError("Revise cada item, a quantidade e o vínculo com a despensa.");
      return;
    }
    if (receiptDraft.total === null || !Number.isFinite(receiptDraft.total) || receiptDraft.total < 0 || !receiptDraft.invoiceDate) {
      setError("Informe um total e uma data válidos para a nota.");
      return;
    }

    await runAction(async () => {
      const { error: importError } = await supabase.rpc("import_household_receipt", {
        target_household_id: householdId,
        request_idempotency_key: receiptDraft.idempotencyKey,
        receipt_access_key: receiptDraft.accessKey,
        receipt_merchant: receiptDraft.merchant,
        receipt_date: receiptDraft.invoiceDate,
        receipt_total: receiptDraft.total,
        receipt_items: receiptDraft.items.map((item) => ({
          inventoryItemId: item.inventoryItemId,
          newItemName: item.newItemName.trim(),
          category: item.category,
          quantity: item.stockQuantity,
          unit: item.stockUnit,
          unitPrice: item.unitPrice,
        })),
      });
      if (importError) {
        if (importError.message.includes("already been imported")) {
          throw new Error("Esta nota já foi importada. Não lancei a despesa novamente.");
        }
        throw importError;
      }
      setReceiptDraft(null);
      setPantryView("stock");
    }, "Nota registrada: estoque atualizado e despesa lançada.");
  }

  async function payBill(bill: Bill) {
    if (!supabase) return;
    await runAction(async () => {
      const { error: payError } = await supabase.rpc("pay_household_bill", { target_bill_id: bill.id });
      if (payError) throw payError;
    }, "Conta paga e despesa adicionada ao extrato.");
  }

  async function completeMaintenance(item: Maintenance) {
    if (!supabase) return;
    const shouldAddCost = item.estimated_cost && item.estimated_cost > 0
      ? window.confirm(`Concluir "${item.title}" e lançar ${money.format(item.estimated_cost)} no Financeiro?`)
      : false;
    await runAction(async () => {
      const completedAt = new Date();
      const nextDue = item.trigger_type === "calendar"
        ? calculateNextCalendarDueDate(completedAt, Number(item.target_value), item.unit_label)
        : null;
      const { error: updateError } = await supabase.from("maintenances").update({
        current_value: 0,
        last_done_at: completedAt.toISOString(),
        next_due_date: nextDue,
      }).eq("id", item.id).eq("household_id", householdId);
      if (updateError) throw updateError;
      if (shouldAddCost) {
        const { error: transactionError } = await supabase.from("transactions").insert({
          household_id: householdId,
          title: `Manutenção: ${item.title}`,
          amount: item.estimated_cost,
          type: "expense",
          category: "Manutenção",
          date: completedAt.toISOString().slice(0, 10),
        });
        if (transactionError) throw transactionError;
      }
    }, "Manutenção concluída.");
  }

  async function toggleTaskStatus(task: HouseholdTask) {
    if (!supabase) return;
    const completed = task.status === "pending";
    await runAction(async () => {
      const { error: updateError } = await supabase.from("household_tasks").update({
        status: completed ? "completed" : "pending",
        completed_at: completed ? new Date().toISOString() : null,
      }).eq("id", task.id).eq("household_id", householdId);
      if (updateError) throw updateError;
    }, completed ? "Tarefa concluída." : "Tarefa reaberta.");
  }

  async function syncSmartDevices() {
    await runAction(async () => {
      const response = await fetch("/api/smart-home/devices/sync", { method: "POST" });
      const result = await response.json() as { synced?: number; error?: string };
      if (!response.ok) throw new Error(result.error || "Falha ao sincronizar dispositivos.");
    }, "Dispositivos sincronizados.");
  }

  async function syncLGWasher() {
    await runAction(async () => {
      const response = await fetch("/api/smart-home/lg-thinq/sync", { method: "POST" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Falha ao consultar a lava-roupas LG.");
    }, "Estado da lava-roupas atualizado.");
  }

  async function askAI() {
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/ai/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const result = await response.json() as { question?: string; content?: string; error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível gerar uma dica.");
      setQuestion("");
      await refresh();
      showNotice("Nova dica da Inteligência LarEmDia.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível gerar uma dica.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      setError(signOutError.message);
      return;
    }
    window.location.replace("/login");
  }

  async function enablePushNotifications() {
    setError("");
    setPushBusy(true);
    try {
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) throw new Error("Configure NEXT_PUBLIC_VAPID_PUBLIC_KEY antes de ativar notificações.");
      const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (isIos && !isStandalone) {
        throw new Error("No iPhone, primeiro adicione o LarEmDia à Tela de Início e abra pelo ícone instalado.");
      }
      const permission = await Notification.requestPermission();
      setPushPermission(permission);
      if (permission !== "granted") throw new Error("Permita notificações do LarEmDia nas configurações do iPhone.");

      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeVapidKey(publicKey),
      });
      const response = await fetch("/api/push/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível registrar este iPhone para notificações.");
      setPushSubscribed(true);
      showNotice("Notificações do LarEmDia ativadas neste aparelho.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível ativar notificações.");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePushNotifications() {
    setError("");
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        setPushSubscribed(false);
        return;
      }
      const response = await fetch("/api/push/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível desativar notificações.");
      await subscription.unsubscribe();
      setPushSubscribed(false);
      showNotice("Notificações desativadas neste aparelho.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível desativar notificações.");
    } finally {
      setPushBusy(false);
    }
  }

  if (setupError) {
    return <main className="grid min-h-[100svh] place-items-center px-6"><div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-card"><h1 className="text-xl font-bold">Configure o LarEmDia</h1><p className="mt-2 text-sm text-gray-600">{setupError}</p><p className="mt-3 text-xs text-gray-500">Copie .env.example para .env.local e informe as chaves do projeto Supabase.</p></div></main>;
  }

  return (
    <div className="min-h-[100svh] w-full bg-ios-background">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#E5E5EA]/80 bg-white/90 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] backdrop-blur-xl md:px-6 md:py-4 xl:px-8">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600 text-white shadow-sm"><House size={19} /></div>
          <div><h1 className="text-[17px] font-bold leading-tight tracking-tight">LarEmDia</h1><p className="text-[11px] font-medium leading-tight text-gray-500">Sistema da casa · {householdName}</p></div>
        </div>
        <nav aria-label="Navegação principal" className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 md:flex">
          {navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className={`flex shrink-0 items-center gap-1 rounded-xl px-1.5 py-2 text-[10px] font-semibold transition lg:gap-1.5 lg:px-2 lg:text-[11px] xl:text-xs ${tab === id ? "bg-blue-50 text-ios-blue" : "text-gray-500 hover:bg-gray-100 hover:text-gray-800"}`}><Icon size={16} /><span>{label}</span></button>)}
        </nav>
        <button onClick={() => setModal("settings")} aria-label={`Configurações e sair de ${userEmail}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-gray-600 transition hover:bg-gray-100"><Settings size={19} /></button>
      </header>

      <main className="w-full space-y-5 px-4 pb-28 pt-4 sm:px-6 md:px-8 md:pb-8 md:pt-6 xl:px-10 2xl:px-12">
        {error && <div role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 px-4 py-3 text-sm text-ios-red"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><span>{error}</span><button className="ml-auto font-semibold" onClick={() => setError("")}>OK</button></div>}
        {notice && <div role="status" className="rounded-2xl bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}</div>}
        {loading && !inventory.length && !transactions.length && <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500"><LoaderCircle className="animate-spin" size={18} /> Carregando sua casa…</div>}

        {tab === "home" && (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            <section className="rounded-3xl bg-gradient-to-br from-ios-blue to-[#4BA2FF] p-5 text-white shadow-card md:col-span-2">
              <p className="text-sm text-white/80">Saldo do mês</p>
              <p className="mt-1 text-3xl font-bold tracking-tight">{money.format(totals.balance)}</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/15 p-3"><p className="flex items-center gap-1.5 text-xs text-white/80"><ArrowDownLeft size={14} /> Entradas</p><p className="mt-1 font-semibold">{money.format(totals.income)}</p></div>
                <div className="rounded-2xl bg-white/15 p-3"><p className="flex items-center gap-1.5 text-xs text-white/80"><ArrowUpRight size={14} /> Saídas</p><p className="mt-1 font-semibold">{money.format(totals.expenses)}</p></div>
              </div>
            </section>

            <Card title="Próximos vencimentos" action={<button onClick={() => { setTab("finance"); setFinanceView("bills"); }} className="text-sm font-semibold text-ios-blue">Ver todas</button>} className="xl:col-span-2">
              {pendingBills.length ? pendingBills.slice(0, 3).map((bill) => <BillRow key={bill.id} bill={bill} onPay={() => void payBill(bill)} busy={busy} />) : <EmptyState text="Tudo em dia por aqui." />}
            </Card>

            <Card title="Atenção na despensa" action={<button onClick={() => { setTab("pantry"); setPantryView("shopping"); }} className="text-sm font-semibold text-ios-blue">Lista de compras</button>}>
              {lowStock.length ? lowStock.slice(0, 3).map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div><p className="font-medium">{item.name}</p><p className="text-xs text-gray-500">{item.quantity} {item.unit} · mínimo {item.min_quantity}</p></div><span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-ios-orange">Repor</span></div>) : <EmptyState text="Estoque em dia. Boa!" />}
            </Card>

            <Card title={`Tarefas pendentes · ${pendingTasks.length}`} action={<button onClick={() => setTab("tasks")} className="text-sm font-semibold text-ios-blue">Ver tarefas</button>}>
              {upcomingTasks.length ? upcomingTasks.map((task) => <div key={task.id} className="border-t border-gray-100 py-3 first:border-0"><p className="font-medium">{task.title}</p><p className="text-xs text-gray-500">{task.assigned_profile_id ? profileLabel(task.assigned_profile_id, profiles) : "Sem responsável"}{task.due_date ? ` · até ${dateLabel(task.due_date)}` : ""}</p></div>) : <EmptyState text="Nenhuma tarefa pendente." />}
            </Card>

            <div className="md:col-span-2 xl:col-span-2">
            <AISection
              insights={insights}
              forecasts={upcomingRestockForecast}
              hasInventory={inventory.length > 0}
              question={question}
              setQuestion={setQuestion}
              onAsk={() => void askAI()}
              busy={busy}
            />
            </div>
          </div>
        )}

        {tab === "finance" && (
          <div className="w-full space-y-5">
            <Card title="Visão financeira" action={<div className="flex items-center gap-1">
              {financeProfileFilter !== "family" && <button onClick={() => { setEditingProfileId(financeProfileFilter); setModal("profile"); }} aria-label="Renomear perfil selecionado" className="grid h-9 w-9 place-items-center rounded-full bg-gray-100 text-gray-600"><Pencil size={16} /></button>}
              <button onClick={() => { setEditingProfileId(null); setModal("profile"); }} aria-label="Adicionar perfil familiar" className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue"><Plus size={19} /></button>
            </div>}>
              <select value={financeProfileFilter} onChange={(event) => setFinanceProfileFilter(event.target.value)} className={`${inputClass} text-sm`}>
                <option value="family">Família · todos os perfis</option>
                {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
              </select>
              <p className="mt-2 text-xs text-gray-500">A visão Família soma os lançamentos dos perfis e os compartilhados.</p>
            </Card>
            <section className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <SummaryCard label="Entradas" amount={financeTotals.income} color="text-ios-green" />
              <SummaryCard label="Saídas" amount={financeTotals.expenses} color="text-ios-red" />
              <SummaryCard label={`Saldo · ${financeProfileName}`} amount={financeTotals.balance} color="text-ios-blue" />
            </section>
            <Segmented value={financeView} onChange={setFinanceView} options={[["bills", "Contas a pagar"], ["statement", "Extrato"]]} />
            <Card title={financeView === "bills" ? `Contas · ${financeProfileName}` : `Movimentações · ${financeProfileName}`} action={<button onClick={() => setModal(financeView === "bills" ? "bill" : "transaction")} className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue"><Plus size={19} /></button>}>
              {financeView === "bills" ? (financeBills.length ? financeBills.map((bill) => <BillRow key={bill.id} bill={bill} profileName={profileLabel(bill.profile_id, profiles)} onPay={() => void payBill(bill)} busy={busy} />) : <EmptyState text="Nenhuma conta cadastrada nesta visão." />) :
                (financeTransactions.length ? financeTransactions.map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div className="min-w-0"><p className="truncate font-medium">{item.title}</p><p className="text-xs text-gray-500">{item.category} · {dateLabel(item.date)} · {profileLabel(item.profile_id, profiles)}</p></div><p className={`shrink-0 font-semibold ${item.type === "income" ? "text-ios-green" : "text-gray-900"}`}>{item.type === "income" ? "+" : "−"}{money.format(item.amount)}</p></div>) : <EmptyState text="Seu extrato ainda está vazio." />)}
            </Card>
            {financeView === "bills" && <button onClick={() => setModal("transaction")} className="w-full rounded-2xl bg-white py-3.5 text-sm font-semibold text-ios-blue shadow-card">Adicionar receita ou despesa</button>}
          </div>
        )}

        {tab === "pantry" && (
          <div className="w-full space-y-5">
            <div className="flex items-center justify-between">
              <div><p className="text-sm text-gray-500">{inventory.length} itens cadastrados</p><h2 className="text-2xl font-bold">Despensa & compras</h2></div>
              <button onClick={() => { setInventoryUnit("un"); setModal("inventory"); }} className="grid h-10 w-10 place-items-center rounded-full bg-ios-blue text-white"><Plus size={20} /></button>
            </div>
            <Segmented value={pantryView} onChange={(view) => {
              setPantryView(view);
              if (view === "shopping") setPantryStockFilter("all");
            }} options={[["stock", "Estoque"], ["shopping", `Compras${lowStock.length ? ` · ${lowStock.length}` : ""}`]]} />
            <input
              ref={receiptInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void readReceipt(file);
              }}
            />
            <section aria-label="Filtros da despensa" className="space-y-3 rounded-2xl bg-white p-3 shadow-card">
              <label className="relative block">
                <Search aria-hidden="true" size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  value={pantrySearch}
                  onChange={(event) => setPantrySearch(event.target.value)}
                  placeholder="Buscar por nome, categoria ou unidade"
                  aria-label="Buscar itens da despensa"
                  className="w-full rounded-xl bg-ios-background py-3 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-blue-200"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filtrar por categoria"
                  value={pantryCategoryFilter}
                  onChange={(event) => setPantryCategoryFilter(event.target.value)}
                  className="min-w-0 rounded-xl bg-ios-background px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200"
                >
                  <option value="all">Todas as categorias</option>
                  {pantryCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
                {pantryView === "stock" && <select
                  aria-label="Filtrar por nível de estoque"
                  value={pantryStockFilter}
                  onChange={(event) => setPantryStockFilter(event.target.value as typeof pantryStockFilter)}
                  className="min-w-0 rounded-xl bg-ios-background px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200"
                >
                  <option value="all">Qualquer estoque</option>
                  <option value="low">Abaixo do mínimo</option>
                  <option value="available">Estoque adequado</option>
                </select>}
                <select
                  aria-label="Ordenar itens"
                  value={pantrySort}
                  onChange={(event) => setPantrySort(event.target.value as typeof pantrySort)}
                  className={`min-w-0 rounded-xl bg-ios-background px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200 ${pantryView === "stock" ? "col-span-2" : ""}`}
                >
                  <option value="name">Ordenar: nome</option>
                  <option value="category">Ordenar: categoria</option>
                  <option value="quantity-asc">Menor quantidade</option>
                  <option value="quantity-desc">Maior quantidade</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-gray-500">
                  {pantryView === "stock"
                    ? `${filteredInventory.length} de ${inventory.length} itens`
                    : `${filteredLowStock.length} de ${lowStock.length} para repor`}
                </p>
                {hasPantryFilters && <button
                  type="button"
                  onClick={() => {
                    setPantrySearch("");
                    setPantryCategoryFilter("all");
                    setPantryStockFilter("all");
                    setPantrySort("name");
                  }}
                  className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ios-blue"
                >Limpar filtros</button>}
              </div>
            </section>
            {pantryView === "stock" ? (
              <Card title="Estoque da casa" action={
                <button
                  onClick={() => receiptInputRef.current?.click()}
                  disabled={receiptImportBusy || busy}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-ios-blue disabled:opacity-50"
                >
                  {receiptImportBusy ? <LoaderCircle className="animate-spin" size={16} /> : <Camera size={16} />}
                  {receiptImportBusy ? "Lendo nota…" : "Fotografar nota"}
                </button>
              }>
                {filteredInventory.length ? filteredInventory.map((item) => {
                  const daysUntilEmpty = inventoryForecastById.get(item.id)?.daysUntilEmpty;
                  const adjustmentAmount = stockAdjustmentAmount(item.unit);
                  const consumeAmount = Math.min(adjustmentAmount, Number(item.quantity));
                  return <div key={item.id} className="flex items-center gap-3 border-t border-gray-100 py-3 first:border-0">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{item.name}</p><p className="text-xs text-gray-500">{item.category}{item.avg_days_per_unit ? ` · uso médio: 1 ${item.unit} a cada ~${Number(item.avg_days_per_unit).toFixed(0)} dias` : ""}</p><p className={`mt-0.5 text-sm ${Number(item.quantity) <= Number(item.min_quantity) ? "font-semibold text-ios-orange" : "text-gray-600"}`}>{item.quantity} {item.unit} <span className="font-normal text-gray-400">/ mínimo {item.min_quantity}</span></p>{daysUntilEmpty !== null && daysUntilEmpty !== undefined && <p className="mt-1 text-xs font-medium text-purple-700">No ritmo atual, estoque para ~{daysUntilEmpty} dias</p>}</div>
                  <div className="flex shrink-0 items-center gap-1.5"><button aria-label={`Consumir ${consumeAmount} ${item.unit} de ${item.name}`} title={`Consumir ${consumeAmount} ${item.unit}`} onClick={() => void changeStock(item, "consume")} disabled={busy || Number(item.quantity) <= 0} className="grid h-9 w-9 place-items-center rounded-full bg-gray-100 text-gray-700 disabled:opacity-40"><Minus size={16} /></button><button aria-label={`Repor ${adjustmentAmount} ${item.unit} de ${item.name}`} title={`Repor ${adjustmentAmount} ${item.unit}`} onClick={() => void changeStock(item, "restock")} disabled={busy} className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue disabled:opacity-40"><Plus size={16} /></button><button aria-label={`Excluir ${item.name} da despensa`} title="Excluir item e histórico relacionado" onClick={() => void deleteInventoryItem(item)} disabled={busy} className="grid h-9 w-9 place-items-center rounded-full bg-red-50 text-ios-red disabled:opacity-40"><Trash2 size={16} /></button></div>
                </div>;
                }) : <EmptyState text={inventory.length ? "Nenhum item encontrado. Ajuste ou limpe os filtros." : "Adicione itens para acompanhar a despensa."} />}
              </Card>
            ) : (
              <>
                <Card title="Precisa comprar">
                  {filteredLowStock.length ? filteredLowStock.map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-orange-50 text-ios-orange"><ShoppingCart size={17} /></div><div><p className="font-medium">{item.name}</p><p className="text-xs text-gray-500">{item.category} · Estoque: {item.quantity} {item.unit}</p></div></div><span className="text-sm text-gray-500">mín. {item.min_quantity}</span></div>) : <EmptyState text={lowStock.length ? "Nenhum item encontrado. Ajuste ou limpe os filtros." : "Sua lista está vazia; estoque completo!"} />}
                </Card>
                <button onClick={() => void finishPurchase()} disabled={!lowStock.length || busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-ios-green py-3.5 font-semibold text-white shadow-card disabled:opacity-50"><Check size={18} /> Compra manual</button>
                <p className="px-2 text-center text-xs text-gray-500">A compra manual repõe todos os itens abaixo do mínimo, inclusive os ocultos pelos filtros, e lança o total como despesa.</p>
              </>
            )}
          </div>
        )}

        {tab === "tasks" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-sm text-gray-500">Organize o que precisa ser feito</p><h2 className="text-2xl font-bold">Tarefas da casa</h2></div>
              <button onClick={openTaskModal} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ios-blue text-white" aria-label="Adicionar tarefa"><Plus size={20} /></button>
            </div>
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-white p-4 shadow-card"><p className="text-xs text-gray-500">A fazer</p><p className="mt-1 text-2xl font-bold text-ios-blue">{pendingTasks.length}</p></div>
              <div className="rounded-2xl bg-white p-4 shadow-card"><p className="text-xs text-gray-500">Sem responsável</p><p className="mt-1 text-2xl font-bold text-ios-orange">{unassignedTasks.length}</p></div>
              <div className="rounded-2xl bg-white p-4 shadow-card"><p className="text-xs text-gray-500">Concluídas</p><p className="mt-1 text-2xl font-bold text-ios-green">{tasks.length - pendingTasks.length}</p></div>
            </section>
            <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
              <div className="space-y-4">
                <Segmented value={taskStatusFilter} onChange={setTaskStatusFilter} options={[["pending", `A fazer · ${pendingTasks.length}`], ["completed", `Concluídas · ${tasks.length - pendingTasks.length}`]]} />
                <Card title={taskStatusFilter === "pending" ? "Tarefas em aberto" : "Tarefas concluídas"}>
                  {visibleTasks.length
                    ? visibleTasks.map((task) => <TaskRow key={task.id} task={task} profiles={profiles} onToggle={() => void toggleTaskStatus(task)} busy={busy} />)
                    : <EmptyState text={taskStatusFilter === "pending" ? "Nenhuma tarefa pendente. Bom trabalho!" : "As tarefas concluídas aparecerão aqui."} />}
                </Card>
              </div>
              <Card title="Por responsável">
                <p className="mb-2 text-xs leading-relaxed text-gray-500">As tarefas usam os mesmos perfis da área Financeiro.</p>
                {profiles.map((profile) => {
                  const count = pendingTasks.filter((task) => task.assigned_profile_id === profile.id).length;
                  return <div key={profile.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><span className="font-medium">{profile.name}</span><span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-ios-blue">{count} pendente{count === 1 ? "" : "s"}</span></div>;
                })}
                {unassignedTasks.length > 0 && <div className="flex items-center justify-between border-t border-gray-100 py-3"><span className="font-medium text-gray-500">Sem responsável</span><span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-ios-orange">{unassignedTasks.length}</span></div>}
              </Card>
            </div>
          </div>
        )}

        {tab === "maintenance" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div><p className="text-sm text-gray-500">Cuide da sua casa</p><h2 className="text-2xl font-bold">Manutenções</h2></div>
              <button onClick={openMaintenanceModal} className="grid h-10 w-10 place-items-center rounded-full bg-ios-blue text-white"><Plus size={20} /></button>
            </div>
            {maintenances.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{maintenances.map((item) => {
              const progress = Math.min(100, Math.round(Number(item.current_value) / Number(item.target_value) * 100));
              const due = item.next_due_date && new Date(`${item.next_due_date}T23:59:59`) < new Date();
              return <Card key={item.id}>
                <div className="flex items-start justify-between gap-3"><div className="flex items-start gap-3"><div className={`grid h-10 w-10 place-items-center rounded-xl ${due || progress >= 90 ? "bg-orange-50 text-ios-orange" : "bg-blue-50 text-ios-blue"}`}>{item.trigger_type === "calendar" ? <CalendarDays size={19} /> : <Clock3 size={19} />}</div><div><h3 className="font-semibold">{item.title}</h3><p className="text-xs text-gray-500">{item.trigger_type === "calendar" ? `Próxima: ${item.next_due_date ? dateLabel(item.next_due_date) : "não definida"}` : `Por uso · ${item.unit_label}`}</p></div></div><span className="text-xs font-semibold text-gray-500">{progress}%</span></div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full ${progress >= 90 ? "bg-ios-orange" : "bg-ios-blue"}`} style={{ width: `${progress}%` }} /></div>
                <div className="mt-2 flex items-center justify-between text-xs text-gray-500"><span>{formatMaintenanceValue(Number(item.current_value), item.unit_label)} / {formatMaintenanceValue(Number(item.target_value), item.unit_label)}</span>{item.estimated_cost ? <span>Estimativa {money.format(item.estimated_cost)}</span> : null}</div>
                <button onClick={() => void completeMaintenance(item)} disabled={busy} className="mt-4 w-full rounded-xl bg-gray-100 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50">Concluir manutenção</button>
              </Card>;
            })}</div> : <Card><EmptyState text="Nenhuma manutenção cadastrada." /><button onClick={openMaintenanceModal} className="mt-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue">Adicionar manutenção</button></Card>}
          </div>
        )}

        {tab === "smart" && (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <section className="rounded-3xl bg-gradient-to-br from-[#252A37] to-[#454E63] p-5 text-white shadow-card md:col-span-2 xl:col-span-3">
              <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15"><Wifi size={21} /></div><div><p className="text-lg font-bold">Casa Inteligente</p><p className="text-sm text-white/70">Eventos e automações da família</p></div></div>
              <p className="mt-4 text-sm text-white/80">Este app está configurado para uso pessoal e não permite criar famílias ou convidar outras contas.</p>
            </section>
            <Card title="Alexa: gerencie por voz" action={<Link href="/tutoriais/alexa" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ios-blue"><BookOpen size={16} /> Tutorial</Link>}>
              <p className="text-sm leading-relaxed text-gray-600">Consulte e atualize despensa, compras, financeiro, tarefas e manutenções pela skill privada LarEmDia. A Alexa confirma cada alteração antes de gravar; a IA também pode responder perguntas sobre a casa.</p>
              <Link href="/tutoriais/alexa" className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue"><BookOpen size={16} /> Ver comandos e exemplos</Link>
            </Card>
            <Card title="Lava-roupas LG ThinQ" action={<button onClick={() => void syncLGWasher()} disabled={busy} aria-label="Consultar lava-roupas LG ThinQ" className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue disabled:opacity-50"><RefreshCw size={17} className={busy ? "animate-spin" : ""} /></button>}>
              <p className="text-sm leading-relaxed text-gray-600">Integração somente de leitura. A Alexa não fornece um webhook para os anúncios da integração LG, então o Supabase consulta diretamente a LG a cada 15 minutos. Ao detectar a transição de ciclo ativo para concluído, o LarEmDia atualiza o estoque e a manutenção.</p>
              <button onClick={() => void syncLGWasher()} disabled={busy} className="mt-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue disabled:opacity-50">Consultar agora</button>
            </Card>
            <div className="xl:col-span-2">
            <Card title="Interruptores e iluminação" action={<button onClick={() => void syncSmartDevices()} disabled={busy} aria-label="Atualizar aparelhos Smart Life" className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue disabled:opacity-50"><RefreshCw size={17} className={busy ? "animate-spin" : ""} /></button>}>
              <p className="mb-3 text-xs text-gray-500">Estado da nuvem Smart Life · atualização automática a cada 15 minutos após configurar o agendamento do Supabase.</p>
              {devicesWithSwitches.length ? <div className="space-y-3">
                {devicesWithSwitches.map(({ device, switches }) => <article key={device.id} className="rounded-2xl border border-slate-200/70 bg-white p-3.5 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${switches.some((item) => item.isOn) ? "bg-amber-100 text-amber-600" : "bg-slate-100 text-slate-500"}`}><Lightbulb size={20} /></div>
                      <div className="min-w-0"><p className="truncate text-sm font-bold">{device.name}</p><p className="text-[11px] text-gray-500">{device.online ? "Conectado" : device.online === false ? "Offline · mostrando último estado" : "Conexão desconhecida"}</p></div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${device.online ? "bg-green-50 text-ios-green" : device.online === false ? "bg-gray-100 text-gray-500" : "bg-orange-50 text-ios-orange"}`}>{device.online ? "Online" : device.online === false ? "Offline" : "—"}</span>
                  </div>
                  <div className="mt-3 grid gap-2 xl:grid-cols-2">
                    {switches.map((item) => <div key={item.code} role="img" aria-label={`${item.label}: ${item.isOn ? "Ligado" : "Desligado"}`} className="flex min-w-0 items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-2">
                      <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${item.isOn ? "bg-amber-100 text-amber-600" : "bg-white text-slate-400"}`}><Power size={16} /></div>
                      <div className="min-w-0 flex-1"><p className="break-words text-xs font-semibold leading-tight text-slate-700">{item.label}</p><p className={`text-xs font-bold ${item.isOn ? "text-ios-green" : "text-slate-500"}`}>{item.isOn ? "Ligado" : "Desligado"}</p></div>
                      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${item.isOn ? "bg-ios-green" : "bg-slate-300"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${item.isOn ? "translate-x-[22px]" : "translate-x-0.5"}`} /></span>
                    </div>)}
                  </div>
                  {device.last_synced_at && <p className="mt-2 text-right text-[10px] text-gray-400">Atualizado {dateTimeLabel(device.last_synced_at)}</p>}
                </article>)}
              </div> : <EmptyState text="Nenhum status de interruptor disponível ainda." />}
              {!smartDevices.length && <button onClick={() => void syncSmartDevices()} disabled={busy} className="mt-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue disabled:opacity-50">Conectar e atualizar dispositivos</button>}
              {!!devicesWithoutSwitches.length && <div className="mt-4 border-t border-gray-100 pt-3">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Outros dispositivos</h3>
                {devicesWithoutSwitches.map((device) => {
                  const rawWasherState = device.state?.find((entry) => entry.code === "runState.currentState")?.value;
                  const washerState = typeof rawWasherState === "string" ? rawWasherState : null;
                  return <div key={device.id} className="flex items-center justify-between border-t border-gray-100 py-2.5 first:border-0">
                  <div className="flex min-w-0 items-center gap-2"><Power size={16} className="shrink-0 text-gray-400" /><div className="min-w-0"><p className="truncate text-sm font-semibold">{device.name}</p><p className="text-[10px] text-gray-500">{device.provider === "tuya" ? "Smart Life" : device.provider === "lg_thinq" ? "LG ThinQ" : device.provider}{washerState ? ` · ciclo: ${washerState}` : ""}</p></div></div>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${device.online ? "bg-green-50 text-ios-green" : "bg-gray-100 text-gray-500"}`}>{device.online ? "Online" : device.online === false ? "Offline" : "Sem status"}</span>
                </div>;
                })}
              </div>}
              {smartDevices.length > 0 && <button onClick={() => void syncSmartDevices()} disabled={busy} className="mt-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue disabled:opacity-50">Atualizar agora</button>}
            </Card>
            </div>
            <Card title="Eventos recentes">
              {events.length ? events.map((item) => <div key={item.id} className="flex items-start gap-3 border-t border-gray-100 py-3 first:border-0"><div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-50 text-ios-blue"><Wifi size={15} /></div><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{eventLabel(item.event_type)}</p><p className="mt-0.5 text-xs text-gray-500">{item.source} · {dateTimeLabel(item.created_at)}</p></div></div>) : <EmptyState text="Ainda não recebemos eventos." />}
            </Card>
          </div>
        )}
      </main>

      <nav aria-label="Navegação principal" className="fixed inset-x-0 bottom-0 z-20 w-full border-t border-black/5 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="mx-auto grid w-full max-w-lg grid-cols-6 px-1 pt-2">
          {navItems.map(({ id, mobileLabel, icon: Icon }) => <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 text-[9px] font-medium ${tab === id ? "text-ios-blue" : "text-gray-500"}`}><Icon size={19} strokeWidth={tab === id ? 2.5 : 1.8} /><span className="truncate">{mobileLabel}</span></button>)}
        </div>
      </nav>

      {modal && <ModalShell title={modal === "profile" && editingProfileId ? "Renomear perfil" : modalTitle(modal)} onClose={() => { setEditingProfileId(null); setModal(null); }}>
        {modal === "settings" ? <div className="space-y-4">
          <section className="rounded-2xl bg-slate-50 p-4">
            <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-ios-blue"><BellRing size={19} /></div><div><h3 className="font-semibold">Notificações do iPhone</h3><p className="text-xs text-gray-500">{pushSubscribed ? "Ativas neste aparelho" : "Contas, estoque baixo e manutenções"}</p></div></div>
            <p className="mt-3 text-xs leading-relaxed text-gray-600">Para receber avisos mesmo com o LarEmDia fechado, abra este site no Safari e escolha Compartilhar → Adicionar à Tela de Início. O push exige iOS 16.4 ou posterior e permissão do sistema.</p>
            {!pushSupported ? <p className="mt-3 text-xs font-medium text-ios-orange">Este navegador não oferece suporte a notificações push.</p> : pushSubscribed
              ? <button onClick={() => void disablePushNotifications()} disabled={pushBusy} className="mt-3 w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50">Desativar neste aparelho</button>
              : <button onClick={() => void enablePushNotifications()} disabled={pushBusy || pushPermission === "denied"} className="mt-3 w-full rounded-xl bg-ios-blue py-2.5 text-sm font-semibold text-white disabled:opacity-50">{pushBusy ? "Ativando…" : "Ativar notificações"}</button>}
            {pushPermission === "denied" && <p className="mt-2 text-xs text-ios-red">A permissão foi negada. Altere-a nas configurações do Safari/iPhone.</p>}
          </section>
          <button onClick={() => void signOut()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gray-100 py-3 text-sm font-semibold text-gray-700"><LogOut size={17} /> Sair da conta</button>
        </div> : <form onSubmit={submitForm} className="space-y-3">
          {modal === "profile"
            ? <Field label="Nome do perfil"><input name="name" required maxLength={50} defaultValue={editingProfileId ? profiles.find((profile) => profile.id === editingProfileId)?.name : ""} className={inputClass} placeholder="Ex.: Alex" /></Field>
            : <Field label={modal === "inventory" ? "Nome do item" : "Título"}><input name="title" required maxLength={120} className={inputClass} placeholder={modal === "inventory" ? "Ex.: Arroz" : "Ex.: Conta de energia"} /></Field>}
          {(modal === "transaction" || modal === "bill") && <Field label="Valor (R$)"><input name="amount" type="number" step="0.01" min="0" required className={inputClass} placeholder="0,00" /></Field>}
          {(modal === "transaction" || modal === "bill") && <Field label="Pertence a"><select name="profile_id" defaultValue={financeProfileFilter} className={inputClass}><option value="family">Família · compartilhado</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>}
          {modal === "inventory"
            ? <Field label="Categoria"><select name="category" defaultValue="Alimentos" required className={inputClass}>{inventoryCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></Field>
            : (modal === "transaction" || modal === "bill") && <Field label="Categoria"><input name="category" className={inputClass} placeholder="Outros" /></Field>}
          {modal === "transaction" && <>
            <Field label="Tipo"><select name="type" className={inputClass}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field>
            <Field label="Data"><input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required className={inputClass} /></Field>
          </>}
          {modal === "bill" && <>
            <Field label="Vencimento"><input name="due_date" type="date" required className={inputClass} /></Field>
            <label className="flex items-center gap-2 py-1 text-sm"><input name="recurring" type="checkbox" className="h-4 w-4 accent-[#007AFF]" /> Conta recorrente</label>
          </>}
          {modal === "task" && <>
            <Field label="Detalhes (opcional)"><textarea name="description" rows={3} maxLength={500} className={inputClass} placeholder="Descreva o que precisa ser feito" /></Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Responsável"><select name="assigned_profile_id" defaultValue="none" className={inputClass}><option value="none">Sem responsável</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
              <Field label="Prazo (opcional)"><input name="due_date" type="date" className={inputClass} /></Field>
            </div>
            <Field label="Criado por"><select name="created_by_profile_id" value={taskCreatorProfileId} onChange={(event) => setTaskCreatorProfileId(event.target.value)} required className={inputClass}><option value="">Selecione o perfil</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
            <p className="text-xs leading-relaxed text-gray-500">Como a família usa o mesmo login, escolha o perfil da pessoa que está criando esta tarefa.</p>
          </>}
          {modal === "inventory" && <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantidade"><input name="quantity" type="number" min="0" step={inventoryUnit === "L" || inventoryUnit === "Kg" ? "0.1" : "1"} defaultValue="0" required className={inputClass} /></Field>
              <Field label="Unidade"><select name="unit" value={inventoryUnit} onChange={(event) => { const selected = inventoryUnits.find((unit) => unit === event.target.value); if (selected) setInventoryUnit(selected); }} required className={inputClass}>{inventoryUnits.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></Field>
            </div>
            <p className="text-xs leading-relaxed text-gray-500">Para sabão e amaciante usados pela lava-roupas, cadastre o volume (L/ml) ou peso (Kg/g). A unidade “un” representa uma dose individual.</p>
            <Field label="Mínimo para alerta"><input name="min_quantity" type="number" min="0" step={inventoryUnit === "L" || inventoryUnit === "Kg" ? "0.1" : "1"} defaultValue="1" required className={inputClass} /></Field>
          </>}
          {modal === "maintenance" && <>
            <Field label="Tipo de controle"><select name="trigger_type" value={maintenanceTriggerType} onChange={(event) => changeMaintenanceType(event.target.value)} className={inputClass}><option value="calendar">Por calendário</option><option value="usage">Por uso</option></select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Intervalo"><input name="target_value" type="number" min="1" step={maintenanceUnit === "horas" ? "0.1" : "1"} required value={maintenanceTarget} onChange={(event) => setMaintenanceTarget(event.target.value)} className={inputClass} /></Field>
              <Field label="Unidade"><select name="unit_label" value={maintenanceUnit} onChange={(event) => changeMaintenanceUnit(event.target.value)} className={inputClass}>{maintenanceUnitsByType[maintenanceTriggerType].map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></Field>
            </div>
            {maintenanceTriggerType === "calendar" && <Field label="Próxima data"><input name="next_due_date" type="date" className={inputClass} /></Field>}
            <Field label="Custo estimado (opcional)"><input name="estimated_cost" type="number" min="0" step="0.01" className={inputClass} placeholder="0,00" /></Field>
          </>}
          <button disabled={busy} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-ios-blue py-3 font-semibold text-white disabled:opacity-50">{busy && <LoaderCircle size={17} className="animate-spin" />} Salvar</button>
        </form>
        }
      </ModalShell>}

      {receiptDraft && <ModalShell
        title="Conferir nota fiscal"
        onClose={() => { if (!busy) setReceiptDraft(null); }}
      >
        <div className="space-y-4">
          <p className="rounded-xl bg-blue-50 p-3 text-xs leading-relaxed text-blue-900">
            {receiptDraft.qrDecodeFailed
              ? "Não consegui ler o QR Code; os dados abaixo vieram do Gemini. "
              : "A leitura foi feita pelo Gemini. "}
            Confirme os nomes e quantidades. Só será salvo ao concluir: os itens somam na despensa, não na lista de compras, e o total vira despesa.
          </p>
          {receiptDraft.accessKey ? (
            <div className="rounded-xl bg-gray-50 p-3">
              <p className="break-all text-xs text-gray-600">Chave NFC-e: {receiptDraft.accessKey}</p>
              <a
                href={receiptDraft.sefazUrl ?? "https://sistemas.sefaz.am.gov.br/nfceweb/formConsulta.do"}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-ios-blue"
              >
                Conferir na SEFAZ-AM <ExternalLink size={15} />
              </a>
              <p className="mt-1 text-[11px] leading-relaxed text-gray-500">A consulta oficial pode pedir CAPTCHA; os itens importados vêm da foto.</p>
            </div>
          ) : <p className="rounded-xl bg-orange-50 p-3 text-xs text-orange-900">Não identifiquei a chave/QR da NFC-e. Você ainda pode revisar e importar os dados lidos da foto.</p>}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mercado">
              <input
                value={receiptDraft.merchant ?? ""}
                onChange={(event) => setReceiptDraft({ ...receiptDraft, merchant: event.target.value })}
                maxLength={120}
                className={inputClass}
                placeholder="Nome do estabelecimento"
              />
            </Field>
            <Field label="Data da compra">
              <input
                type="date"
                value={receiptDraft.invoiceDate ?? ""}
                onChange={(event) => setReceiptDraft({ ...receiptDraft, invoiceDate: event.target.value })}
                required
                className={inputClass}
              />
            </Field>
          </div>
          {(!receiptDraft.invoiceDate || receiptDraft.total === null || !Number.isFinite(receiptDraft.total)) && <p className="text-xs leading-relaxed text-ios-orange">Não consegui ler a data ou o total com segurança. Confira e preencha os campos antes de salvar.</p>}
          <Field label="Total da nota (R$)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={receiptDraft.total !== null && Number.isFinite(receiptDraft.total) ? receiptDraft.total : ""}
              onChange={(event) => setReceiptDraft({ ...receiptDraft, total: event.target.valueAsNumber })}
              required
              className={inputClass}
            />
          </Field>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Itens da nota · {receiptDraft.items.length}</h3>
            {receiptDraft.items.map((line, index) => {
              const selectedItem = inventory.find((item) => item.id === line.inventoryItemId);
              return <article key={`${line.description}-${index}`} className="space-y-3 rounded-2xl border border-gray-200 p-3">
                <div>
                  <p className="break-words text-sm font-semibold">{line.description}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    Nota: {line.quantity} {line.unit}{line.lineTotal !== null ? ` · ${money.format(line.lineTotal)}` : ""}
                  </p>
                </div>
                <Field label="Vincular ao estoque">
                  <select
                    value={line.inventoryItemId ?? ""}
                    onChange={(event) => {
                      const nextItem = inventory.find((item) => item.id === event.target.value);
                      const nextUnit = nextItem && receiptUnits.includes(nextItem.unit as ReceiptUnit)
                        ? nextItem.unit as ReceiptUnit
                        : line.unit;
                      updateReceiptLine(index, {
                        inventoryItemId: nextItem?.id ?? null,
                        newItemName: line.description.slice(0, 120),
                        stockQuantity: line.quantity,
                        stockUnit: nextUnit,
                      });
                    }}
                    className={inputClass}
                  >
                    <option value="">Cadastrar como item novo</option>
                    {inventory.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.unit}</option>)}
                  </select>
                </Field>
                {!selectedItem && <>
                  <Field label="Nome na despensa">
                    <input
                      value={line.newItemName}
                      onChange={(event) => updateReceiptLine(index, { newItemName: event.target.value })}
                      maxLength={120}
                      required
                      className={inputClass}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Categoria">
                      <select
                        value={line.category}
                        onChange={(event) => updateReceiptLine(index, { category: event.target.value as ReceiptCategory })}
                        className={inputClass}
                      >
                        {receiptCategories.map((category) => <option key={category} value={category}>{category}</option>)}
                      </select>
                    </Field>
                    <Field label="Unidade">
                      <select
                        value={line.stockUnit}
                        onChange={(event) => updateReceiptLine(index, { stockUnit: event.target.value as ReceiptUnit })}
                        className={inputClass}
                      >
                        {receiptUnits.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                      </select>
                    </Field>
                  </div>
                </>}
                <Field label={`Quantidade a adicionar (${line.stockUnit})`}>
                  <input
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={Number.isFinite(line.stockQuantity) ? line.stockQuantity : ""}
                    onChange={(event) => updateReceiptLine(index, { stockQuantity: event.target.valueAsNumber })}
                    required
                    className={inputClass}
                  />
                </Field>
                {line.unit !== line.stockUnit && <p className="text-xs leading-relaxed text-ios-orange">A unidade da nota ({line.unit}) difere da despensa ({line.stockUnit}). Revise a quantidade a adicionar.</p>}
              </article>;
            })}
          </div>
          <button
            type="button"
            onClick={() => void importReceipt()}
            disabled={busy || receiptImportBusy || !receiptDraft.items.length}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-ios-green py-3 font-semibold text-white disabled:opacity-50"
          >
            {busy ? <LoaderCircle className="animate-spin" size={17} /> : <Check size={17} />}
            Confirmar estoque e despesa
          </button>
        </div>
      </ModalShell>}
    </div>
  );
}

function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-2xl bg-white p-4 shadow-card ${className}`}><div className="mb-2 flex items-center justify-between gap-3">{title && <h2 className="font-semibold tracking-tight">{title}</h2>}{action}</div>{children}</section>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="py-4 text-center text-sm text-gray-500">{text}</p>;
}

function SummaryCard({ label, amount, color }: { label: string; amount: number; color: string }) {
  return <div className="min-w-0 rounded-2xl bg-white p-3 shadow-card"><p className="text-xs text-gray-500">{label}</p><p className={`mt-1 truncate text-sm font-bold ${color}`}>{money.format(amount)}</p></div>;
}

function BillRow({ bill, onPay, busy, profileName }: { bill: Bill; onPay: () => void; busy: boolean; profileName?: string }) {
  return <div className="flex items-center gap-3 border-t border-gray-100 py-3 first:border-0">
    <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${bill.paid ? "bg-green-50 text-ios-green" : "bg-orange-50 text-ios-orange"}`}>{bill.paid ? <Check size={18} /> : <CircleDollarSign size={18} />}</div>
    <div className="min-w-0 flex-1"><p className="truncate font-medium">{bill.title}</p><p className="text-xs text-gray-500">{bill.category} · vence {dateLabel(bill.due_date)}{profileName ? ` · ${profileName}` : ""}</p></div>
    <div className="text-right"><p className="text-sm font-semibold">{money.format(bill.amount)}</p>{bill.paid ? <p className="text-[11px] text-ios-green">Paga</p> : <button disabled={busy} onClick={onPay} className="mt-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-ios-blue disabled:opacity-50">Pagar</button>}</div>
  </div>;
}

function TaskRow({ task, profiles, onToggle, busy }: {
  task: HouseholdTask;
  profiles: FamilyProfile[];
  onToggle: () => void;
  busy: boolean;
}) {
  const completed = task.status === "completed";
  const overdue = !completed && task.due_date && new Date(`${task.due_date}T23:59:59`) < new Date();
  const assignee = task.assigned_profile_id
    ? profileLabel(task.assigned_profile_id, profiles)
    : "Sem responsável";

  return <article className="flex items-start gap-3 border-t border-gray-100 py-3 first:border-0">
    <button
      type="button"
      aria-label={completed ? `Reabrir tarefa: ${task.title}` : `Concluir tarefa: ${task.title}`}
      aria-pressed={completed}
      onClick={onToggle}
      disabled={busy}
      className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border transition disabled:opacity-50 ${completed ? "border-ios-green bg-ios-green text-white" : "border-gray-300 bg-white text-transparent hover:border-ios-blue"}`}
    ><Check size={16} /></button>
    <div className="min-w-0 flex-1">
      <h3 className={`break-words font-semibold ${completed ? "text-gray-400 line-through" : "text-gray-900"}`}>{task.title}</h3>
      {task.description && <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-600">{task.description}</p>}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500">
        <span>Responsável: {assignee}</span>
        <span>Criada por: {profileLabel(task.created_by_profile_id, profiles)}</span>
        <span>{dateTimeLabel(task.created_at)}</span>
        {task.due_date && <span className={overdue ? "font-semibold text-ios-red" : ""}>{overdue ? "Atrasada · " : "Prazo · "}{dateLabel(task.due_date)}</span>}
      </div>
    </div>
  </article>;
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (value: T) => void; options: [T, string][] }) {
  return <div className="grid grid-cols-2 rounded-xl bg-[#E4E4E9] p-1">{options.map(([key, label]) => <button key={key} onClick={() => onChange(key)} className={`rounded-lg py-2.5 text-sm font-semibold ${key === value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"}`}>{label}</button>)}</div>;
}

function AISection({ insights, forecasts, hasInventory, question, setQuestion, onAsk, busy }: {
  insights: { id: string; question: string | null; content: string; created_at: string }[];
  forecasts: { id: string; name: string; quantity: number | string; unit: string; daysUntilEmpty: number | null }[];
  hasInventory: boolean;
  question: string;
  setQuestion: (value: string) => void;
  onAsk: () => void;
  busy: boolean;
}) {
  return <Card>
    <div className="mb-3 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-purple-50 text-purple-600"><BrainCircuit size={20} /></div><div><h2 className="font-semibold">Inteligência LarEmDia</h2><p className="text-xs text-gray-500">Respostas curtas com dados da casa</p></div><Sparkles className="ml-auto text-ios-orange" size={18} /></div>
    <div className="mb-3 rounded-xl bg-purple-50/70 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-purple-800">Previsão da despensa</p>
      {forecasts.length
        ? forecasts.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 border-t border-purple-100 py-2 first:border-0"><div className="min-w-0"><p className="truncate text-sm font-semibold text-gray-800">{item.name}</p><p className="text-xs text-gray-600">{item.quantity} {item.unit} · estoque para ~{item.daysUntilEmpty} dias</p></div><span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800">Planejar compra</span></div>)
        : <p className="text-xs leading-relaxed text-gray-600">{hasInventory ? "Ainda sem histórico suficiente. Registre consumos para prever reposições." : "Cadastre itens e registre consumos para prever reposições."}</p>}
    </div>
    <div className="mb-3 space-y-2">{insights.length ? insights.slice(0, 2).map((item) => <div key={item.id} className="rounded-xl bg-[#F8F8FA] p-3 text-sm leading-relaxed text-gray-700"><p className="mb-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-gray-600"><span className="font-semibold text-gray-800">Pergunta:</span> {item.question || "Pergunta não registrada"}</p><p className="whitespace-pre-line">{item.content}</p><p className="mt-2 text-[11px] text-gray-400">{dateTimeLabel(item.created_at)}</p></div>) : <p className="text-sm text-gray-500">Pergunte sobre gastos, estoque ou manutenções.</p>}</div>
    <form onSubmit={(event) => { event.preventDefault(); onAsk(); }} className="flex gap-2">
      <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Ex.: o que preciso comprar primeiro?" className="min-w-0 flex-1 rounded-xl bg-ios-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200" />
      <button disabled={busy} aria-label="Gerar dica" className="grid w-12 shrink-0 place-items-center rounded-xl bg-ios-blue text-white disabled:opacity-50">{busy ? <LoaderCircle className="animate-spin" size={18} /> : <ArrowUpRight size={19} />}</button>
    </form>
  </Card>;
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/35 px-3 pb-[env(safe-area-inset-bottom)] sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="max-h-[90svh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 shadow-2xl sm:rounded-3xl">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><button onClick={onClose} className="rounded-full bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-600">Fechar</button></div>{children}
    </section>
  </div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-medium text-gray-700">{label}<div className="mt-1">{children}</div></label>;
}

const inputClass = "w-full rounded-xl border border-gray-200 bg-white px-3.5 py-3 outline-none focus:border-ios-blue focus:ring-2 focus:ring-blue-100";

function modalTitle(modal: Exclude<Modal, null>) {
  return {
    transaction: "Nova movimentação",
    bill: "Nova conta",
    inventory: "Adicionar à despensa",
    task: "Nova tarefa",
    maintenance: "Nova manutenção",
    profile: "Novo perfil familiar",
    settings: "Configurações",
  }[modal];
}

function profileLabel(profileId: string | null, profiles: FamilyProfile[]) {
  return profileId ? profiles.find((profile) => profile.id === profileId)?.name ?? "Perfil" : "Família";
}

async function prepareReceiptImage(file: File) {
  const sourceUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Não consegui abrir essa imagem. Escolha uma foto JPG ou PNG."));
      image.src = sourceUrl;
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }

  const makeJpeg = async (maxDimension: number, quality: number) => {
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Este navegador não conseguiu preparar a foto.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("Não consegui preparar a foto para leitura.");
    return blob;
  };

  let blob = await makeJpeg(2400, 0.88);
  if (blob.size > 2.8 * 1024 * 1024) blob = await makeJpeg(1800, 0.78);
  if (blob.size > 3 * 1024 * 1024) throw new Error("A foto continua muito grande. Tire outra com menos resolução.");

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Não consegui ler a foto."));
    reader.onerror = () => reject(new Error("Não consegui ler a foto."));
    reader.readAsDataURL(blob);
  });
  const base64Start = dataUrl.indexOf(",");
  if (base64Start < 0) throw new Error("Formato de imagem inválido.");

  const qrUrl = URL.createObjectURL(blob);
  let qrText: string | null = null;
  let qrDecodeFailed = false;
  try {
    const { BrowserQRCodeReader } = await import("@zxing/browser");
    const result = await new BrowserQRCodeReader().decodeFromImageUrl(qrUrl);
    qrText = result.getText();
  } catch {
    qrDecodeFailed = true;
  } finally {
    URL.revokeObjectURL(qrUrl);
  }
  return { blob, base64: dataUrl.slice(base64Start + 1), qrText, qrDecodeFailed };
}

function decodeVapidKey(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(window.atob(padded), (character) => character.charCodeAt(0));
}

function eventLabel(eventType: string) {
  return {
    washer_cycle_complete: "Ciclo da lava-roupas concluído",
    ac_usage_hours: "Uso do ar-condicionado registrado",
    alexa_add_item: "Item adicionado à lista por comando de voz",
  }[eventType] ?? eventType;
}
