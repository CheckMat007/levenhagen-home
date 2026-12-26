"use client";

import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BrainCircuit,
  CalendarDays,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  House,
  LoaderCircle,
  LogOut,
  Minus,
  Plus,
  Refrigerator,
  ShoppingCart,
  Sparkles,
  Wallet,
  Wifi,
  Wrench,
} from "lucide-react";
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Tab = "home" | "finance" | "pantry" | "maintenance" | "smart";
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
};
type Transaction = {
  id: string;
  title: string;
  amount: number;
  type: "income" | "expense";
  category: string;
  date: string;
};
type Maintenance = {
  id: string;
  title: string;
  trigger_type: "calendar" | "usage";
  current_value: number;
  target_value: number;
  unit_label: string;
  next_due_date: string | null;
  estimated_cost: number | null;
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
type Modal = "transaction" | "bill" | "inventory" | "maintenance" | null;

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateLabel = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
const dateTimeLabel = (date: string) => new Date(date).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const navItems: { id: Tab; label: string; icon: typeof House }[] = [
  { id: "home", label: "Início", icon: House },
  { id: "finance", label: "Financeiro", icon: Wallet },
  { id: "pantry", label: "Despensa", icon: Refrigerator },
  { id: "maintenance", label: "Manutenção", icon: Wrench },
  { id: "smart", label: "Casa", icon: Wifi },
];

export default function HomePage() {
  const [supabase, setSupabase] = useState<ReturnType<typeof createClient> | null>(null);
  const [setupError, setSetupError] = useState("");
  const [tab, setTab] = useState<Tab>("home");
  const [financeView, setFinanceView] = useState<"bills" | "statement">("bills");
  const [pantryView, setPantryView] = useState<"stock" | "shopping">("stock");
  const [householdId, setHouseholdId] = useState("");
  const [householdName, setHouseholdName] = useState("Minha família");
  const [userEmail, setUserEmail] = useState("");
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [maintenances, setMaintenances] = useState<Maintenance[]>([]);
  const [events, setEvents] = useState<SmartEvent[]>([]);
  const [smartDevices, setSmartDevices] = useState<SmartDevice[]>([]);
  const [insights, setInsights] = useState<{ id: string; content: string; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState("");

  useEffect(() => {
    try {
      setSupabase(createClient());
    } catch (caught) {
      setSetupError(caught instanceof Error ? caught.message : "Configure o Supabase para continuar.");
      setLoading(false);
    }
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
        { data: maintenanceData, error: maintenanceError },
        { data: eventsData, error: eventsError },
        { data: devicesData, error: devicesError },
        { data: insightsData, error: insightsError },
      ] = await Promise.all([
        supabase.from("households").select("name").eq("id", id).single(),
        supabase.from("inventory_items").select("*").eq("household_id", id).order("name"),
        supabase.from("bills").select("*").eq("household_id", id).order("due_date"),
        supabase.from("transactions").select("*").eq("household_id", id).order("date", { ascending: false }).limit(100),
        supabase.from("maintenances").select("*").eq("household_id", id).order("next_due_date"),
        supabase.from("smart_events").select("*").eq("household_id", id).order("created_at", { ascending: false }).limit(30),
        supabase.from("smart_devices").select("*").eq("household_id", id).order("name"),
        supabase.from("ai_insights").select("*").eq("household_id", id).order("created_at", { ascending: false }).limit(5),
      ]);
      if (householdError) throw householdError;
      if (inventoryError) throw inventoryError;
      if (billsError) throw billsError;
      if (transactionsError) throw transactionsError;
      if (maintenanceError) throw maintenanceError;
      if (eventsError) throw eventsError;
      if (devicesError) throw devicesError;
      if (insightsError) throw insightsError;
      setHouseholdName(household.name);
      setInventory((inventoryData ?? []) as InventoryItem[]);
      setBills((billsData ?? []) as Bill[]);
      setTransactions((transactionsData ?? []) as Transaction[]);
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

  const lowStock = inventory.filter((item) => Number(item.quantity) <= Number(item.min_quantity));
  const pendingBills = bills.filter((bill) => !bill.paid);
  const currentMonthName = new Date().toLocaleDateString("pt-BR", { month: "long" });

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
    await runAction(async () => {
      if (modal === "transaction") {
        const type = String(form.get("type"));
        const { error: insertError } = await supabase.from("transactions").insert({
          household_id: householdId,
          title,
          amount,
          type,
          category: String(form.get("category") ?? "Outros"),
          date: String(form.get("date") || new Date().toISOString().slice(0, 10)),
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
      }
      setModal(null);
    }, "Salvo com sucesso.");
  }

  async function changeStock(item: InventoryItem, action: "consume" | "restock") {
    if (!supabase) return;
    await runAction(async () => {
      const { error: adjustError } = await supabase.rpc("adjust_inventory_stock", {
        target_item_id: item.id,
        quantity_delta: 1,
        action_type: action,
      });
      if (adjustError) throw adjustError;
    }, action === "consume" ? "Consumo registrado." : "Estoque atualizado.");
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
        ? new Date(completedAt.getTime() + Number(item.target_value) * 86400000).toISOString().slice(0, 10)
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

  async function simulate(eventType: string, payload: Record<string, unknown> = {}) {
    await runAction(async () => {
      const response = await fetch("/api/smart-home/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_type: eventType, payload }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Falha ao simular evento.");
    }, "Evento simulado.");
  }

  async function syncSmartDevices() {
    await runAction(async () => {
      const response = await fetch("/api/smart-home/devices/sync", { method: "POST" });
      const result = await response.json() as { synced?: number; error?: string };
      if (!response.ok) throw new Error(result.error || "Falha ao sincronizar dispositivos.");
    }, "Dispositivos sincronizados.");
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
      const result = await response.json() as { content?: string; error?: string };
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

  if (setupError) {
    return <main className="grid min-h-[100svh] place-items-center px-6"><div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-card"><h1 className="text-xl font-bold">Configure o LarEmDia</h1><p className="mt-2 text-sm text-gray-600">{setupError}</p><p className="mt-3 text-xs text-gray-500">Copie .env.example para .env.local e informe as chaves do projeto Supabase.</p></div></main>;
  }

  return (
    <div className="min-h-[100svh]">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 pb-3 pt-[calc(env(safe-area-inset-top)+14px)]">
        <div>
          <p className="text-xs font-medium capitalize text-gray-500">{currentMonthName} · visão da família</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight">Olá, {householdName} 👋</h1>
        </div>
        <button onClick={signOut} aria-label={`Sair de ${userEmail}`} className="grid h-10 w-10 place-items-center rounded-full bg-white text-gray-500 shadow-sm"><LogOut size={18} /></button>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-2 sm:px-5">
        {error && <div role="alert" className="flex items-start gap-2 rounded-2xl bg-red-50 px-4 py-3 text-sm text-ios-red"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><span>{error}</span><button className="ml-auto font-semibold" onClick={() => setError("")}>OK</button></div>}
        {notice && <div role="status" className="rounded-2xl bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}</div>}
        {loading && !inventory.length && !transactions.length && <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500"><LoaderCircle className="animate-spin" size={18} /> Carregando sua casa…</div>}

        {tab === "home" && (
          <>
            <section className="rounded-3xl bg-gradient-to-br from-ios-blue to-[#4BA2FF] p-5 text-white shadow-card">
              <p className="text-sm text-white/80">Saldo do mês</p>
              <p className="mt-1 text-3xl font-bold tracking-tight">{money.format(totals.balance)}</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-white/15 p-3"><p className="flex items-center gap-1.5 text-xs text-white/80"><ArrowDownLeft size={14} /> Entradas</p><p className="mt-1 font-semibold">{money.format(totals.income)}</p></div>
                <div className="rounded-2xl bg-white/15 p-3"><p className="flex items-center gap-1.5 text-xs text-white/80"><ArrowUpRight size={14} /> Saídas</p><p className="mt-1 font-semibold">{money.format(totals.expenses)}</p></div>
              </div>
            </section>

            <Card title="Próximos vencimentos" action={<button onClick={() => { setTab("finance"); setFinanceView("bills"); }} className="text-sm font-semibold text-ios-blue">Ver todas</button>}>
              {pendingBills.length ? pendingBills.slice(0, 3).map((bill) => <BillRow key={bill.id} bill={bill} onPay={() => void payBill(bill)} busy={busy} />) : <EmptyState text="Tudo em dia por aqui." />}
            </Card>

            <Card title="Atenção na despensa" action={<button onClick={() => { setTab("pantry"); setPantryView("shopping"); }} className="text-sm font-semibold text-ios-blue">Lista de compras</button>}>
              {lowStock.length ? lowStock.slice(0, 3).map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div><p className="font-medium">{item.name}</p><p className="text-xs text-gray-500">{item.quantity} {item.unit} · mínimo {item.min_quantity}</p></div><span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-ios-orange">Repor</span></div>) : <EmptyState text="Estoque em dia. Boa!" />}
            </Card>

            <AISection insights={insights} question={question} setQuestion={setQuestion} onAsk={() => void askAI()} busy={busy} />
          </>
        )}

        {tab === "finance" && (
          <>
            <section className="grid grid-cols-3 gap-2">
              <SummaryCard label="Entradas" amount={totals.income} color="text-ios-green" />
              <SummaryCard label="Saídas" amount={totals.expenses} color="text-ios-red" />
              <SummaryCard label="Saldo" amount={totals.balance} color="text-ios-blue" />
            </section>
            <Segmented value={financeView} onChange={setFinanceView} options={[["bills", "Contas a pagar"], ["statement", "Extrato"]]} />
            <Card title={financeView === "bills" ? "Contas da família" : "Movimentações"} action={<button onClick={() => setModal(financeView === "bills" ? "bill" : "transaction")} className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue"><Plus size={19} /></button>}>
              {financeView === "bills" ? (bills.length ? bills.map((bill) => <BillRow key={bill.id} bill={bill} onPay={() => void payBill(bill)} busy={busy} />) : <EmptyState text="Nenhuma conta cadastrada." />) :
                (transactions.length ? transactions.map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div><p className="font-medium">{item.title}</p><p className="text-xs text-gray-500">{item.category} · {dateLabel(item.date)}</p></div><p className={`font-semibold ${item.type === "income" ? "text-ios-green" : "text-gray-900"}`}>{item.type === "income" ? "+" : "−"}{money.format(item.amount)}</p></div>) : <EmptyState text="Seu extrato ainda está vazio." />)}
            </Card>
            {financeView === "bills" && <button onClick={() => setModal("transaction")} className="w-full rounded-2xl bg-white py-3.5 text-sm font-semibold text-ios-blue shadow-card">Adicionar receita ou despesa</button>}
          </>
        )}

        {tab === "pantry" && (
          <>
            <div className="flex items-center justify-between">
              <div><p className="text-sm text-gray-500">{inventory.length} itens cadastrados</p><h2 className="text-2xl font-bold">Despensa & compras</h2></div>
              <button onClick={() => setModal("inventory")} className="grid h-10 w-10 place-items-center rounded-full bg-ios-blue text-white"><Plus size={20} /></button>
            </div>
            <Segmented value={pantryView} onChange={setPantryView} options={[["stock", "Estoque"], ["shopping", `Compras${lowStock.length ? ` · ${lowStock.length}` : ""}`]]} />
            {pantryView === "stock" ? (
              <Card title="Estoque da casa">
                {inventory.length ? inventory.map((item) => <div key={item.id} className="flex items-center gap-3 border-t border-gray-100 py-3 first:border-0">
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{item.name}</p><p className="text-xs text-gray-500">{item.category}{item.avg_days_per_unit ? ` · dura ~${Number(item.avg_days_per_unit).toFixed(0)} dias/un` : ""}</p><p className={`mt-0.5 text-sm ${Number(item.quantity) <= Number(item.min_quantity) ? "font-semibold text-ios-orange" : "text-gray-600"}`}>{item.quantity} {item.unit} <span className="font-normal text-gray-400">/ mínimo {item.min_quantity}</span></p></div>
                  <div className="flex items-center gap-2"><button aria-label={`Consumir ${item.name}`} onClick={() => void changeStock(item, "consume")} disabled={busy || Number(item.quantity) <= 0} className="grid h-9 w-9 place-items-center rounded-full bg-gray-100 text-gray-700 disabled:opacity-40"><Minus size={16} /></button><button aria-label={`Repor ${item.name}`} onClick={() => void changeStock(item, "restock")} disabled={busy} className="grid h-9 w-9 place-items-center rounded-full bg-blue-50 text-ios-blue disabled:opacity-40"><Plus size={16} /></button></div>
                </div>) : <EmptyState text="Adicione itens para acompanhar a despensa." />}
              </Card>
            ) : (
              <>
                <Card title="Precisa comprar">
                  {lowStock.length ? lowStock.map((item) => <div key={item.id} className="flex items-center justify-between border-t border-gray-100 py-3 first:border-0"><div className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-xl bg-orange-50 text-ios-orange"><ShoppingCart size={17} /></div><div><p className="font-medium">{item.name}</p><p className="text-xs text-gray-500">Estoque: {item.quantity} {item.unit}</p></div></div><span className="text-sm text-gray-500">mín. {item.min_quantity}</span></div>) : <EmptyState text="Sua lista está vazia; estoque completo!" />}
                </Card>
                <button onClick={() => void finishPurchase()} disabled={!lowStock.length || busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-ios-green py-3.5 font-semibold text-white shadow-card disabled:opacity-50"><Check size={18} /> Finalizar compra</button>
                <p className="px-2 text-center text-xs text-gray-500">Ao finalizar, os itens abaixo do mínimo serão repostos e o total será lançado como despesa.</p>
              </>
            )}
          </>
        )}

        {tab === "maintenance" && (
          <>
            <div className="flex items-center justify-between">
              <div><p className="text-sm text-gray-500">Cuide da sua casa</p><h2 className="text-2xl font-bold">Manutenções</h2></div>
              <button onClick={() => setModal("maintenance")} className="grid h-10 w-10 place-items-center rounded-full bg-ios-blue text-white"><Plus size={20} /></button>
            </div>
            {maintenances.length ? maintenances.map((item) => {
              const progress = Math.min(100, Math.round(Number(item.current_value) / Number(item.target_value) * 100));
              const due = item.next_due_date && new Date(`${item.next_due_date}T23:59:59`) < new Date();
              return <Card key={item.id}>
                <div className="flex items-start justify-between gap-3"><div className="flex items-start gap-3"><div className={`grid h-10 w-10 place-items-center rounded-xl ${due || progress >= 90 ? "bg-orange-50 text-ios-orange" : "bg-blue-50 text-ios-blue"}`}>{item.trigger_type === "calendar" ? <CalendarDays size={19} /> : <Clock3 size={19} />}</div><div><h3 className="font-semibold">{item.title}</h3><p className="text-xs text-gray-500">{item.trigger_type === "calendar" ? `Próxima: ${item.next_due_date ? dateLabel(item.next_due_date) : "não definida"}` : `Por uso · ${item.unit_label}`}</p></div></div><span className="text-xs font-semibold text-gray-500">{progress}%</span></div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100"><div className={`h-full rounded-full ${progress >= 90 ? "bg-ios-orange" : "bg-ios-blue"}`} style={{ width: `${progress}%` }} /></div>
                <div className="mt-2 flex items-center justify-between text-xs text-gray-500"><span>{item.current_value} / {item.target_value} {item.unit_label}</span>{item.estimated_cost ? <span>Estimativa {money.format(item.estimated_cost)}</span> : null}</div>
                <button onClick={() => void completeMaintenance(item)} disabled={busy} className="mt-4 w-full rounded-xl bg-gray-100 py-2.5 text-sm font-semibold text-gray-700 disabled:opacity-50">Concluir manutenção</button>
              </Card>;
            }) : <Card><EmptyState text="Nenhuma manutenção cadastrada." /><button onClick={() => setModal("maintenance")} className="mt-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue">Adicionar manutenção</button></Card>}
          </>
        )}

        {tab === "smart" && (
          <>
            <section className="rounded-3xl bg-gradient-to-br from-[#252A37] to-[#454E63] p-5 text-white shadow-card">
              <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15"><Wifi size={21} /></div><div><p className="text-lg font-bold">Casa Inteligente</p><p className="text-sm text-white/70">Eventos e automações da família</p></div></div>
              <p className="mt-4 text-sm text-white/80">Este app está configurado para uso pessoal e não permite criar famílias ou convidar outras contas.</p>
            </section>
            <Card title="Simular automação">
              <p className="mb-3 text-sm text-gray-500">Teste eventos: eles atualizam o estoque e as manutenções.</p>
              <div className="grid gap-2">
                <button onClick={() => void simulate("washer_cycle_complete")} disabled={busy} className="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3 text-left text-sm font-medium disabled:opacity-50">Simular ciclo da lava-roupas <ChevronRight size={17} className="text-gray-400" /></button>
                <button onClick={() => void simulate("ac_usage_hours", { hours: 10 })} disabled={busy} className="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3 text-left text-sm font-medium disabled:opacity-50">Adicionar 10h de ar-condicionado <ChevronRight size={17} className="text-gray-400" /></button>
                <button onClick={() => { const name = window.prompt("Qual item adicionar à lista?"); if (name?.trim()) void simulate("alexa_add_item", { name: name.trim() }); }} disabled={busy} className="flex items-center justify-between rounded-xl bg-gray-50 px-3.5 py-3 text-left text-sm font-medium disabled:opacity-50">Testar comando Alexa: adicionar item <ChevronRight size={17} className="text-gray-400" /></button>
              </div>
            </Card>
            <Card title="Dispositivos Smart Life">
              <p className="mb-3 text-sm text-gray-500">Sincronização de leitura. Esta etapa exibe aparelhos e status, sem enviar comandos para eles.</p>
              <button onClick={() => void syncSmartDevices()} disabled={busy} className="mb-3 w-full rounded-xl bg-blue-50 py-2.5 text-sm font-semibold text-ios-blue disabled:opacity-50">
                Sincronizar agora
              </button>
              {smartDevices.length ? smartDevices.map((device) => <div key={device.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-3 first:border-0">
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{device.name}</p><p className="text-xs text-gray-500">{device.provider === "tuya" ? "Smart Life" : device.provider}{device.device_category ? ` · ${device.device_category}` : ""}</p>
                  {device.state?.length > 0 && <p className="mt-1 truncate text-xs text-gray-600">{device.state.map((status) => {
                    if (typeof status.value === "boolean" && /^switch(_\d+)?$/.test(status.code ?? "")) return status.value ? "Ligado" : "Desligado";
                    return `${status.code ?? "Status"}: ${String(status.value)}`;
                  }).join(" · ")}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${device.online ? "bg-green-50 text-ios-green" : device.online === false ? "bg-gray-100 text-gray-500" : "bg-orange-50 text-ios-orange"}`}>{device.online ? "Online" : device.online === false ? "Offline" : "Status indisponível"}</span>
              </div>) : <EmptyState text="Ainda não há dispositivos sincronizados." />}
              {smartDevices.some((device) => device.last_synced_at) && <p className="mt-2 text-xs text-gray-400">Última atualização: {dateTimeLabel(smartDevices.reduce((latest, device) => device.last_synced_at && device.last_synced_at > latest ? device.last_synced_at : latest, ""))}</p>}
            </Card>
            <Card title="Eventos recentes">
              {events.length ? events.map((item) => <div key={item.id} className="flex items-start gap-3 border-t border-gray-100 py-3 first:border-0"><div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-50 text-ios-blue"><Wifi size={15} /></div><div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{eventLabel(item.event_type)}</p><p className="mt-0.5 text-xs text-gray-500">{item.source} · {dateTimeLabel(item.created_at)}</p></div></div>) : <EmptyState text="Ainda não recebemos eventos." />}
            </Card>
          </>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-black/5 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        <div className="mx-auto grid max-w-3xl grid-cols-5 px-1 pt-2">
          {navItems.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setTab(id)} className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium ${tab === id ? "text-ios-blue" : "text-gray-500"}`}><Icon size={21} strokeWidth={tab === id ? 2.5 : 1.8} /><span>{label}</span></button>)}
        </div>
      </nav>

      {modal && <ModalShell title={modalTitle(modal)} onClose={() => setModal(null)}>
        <form onSubmit={submitForm} className="space-y-3">
          <Field label={modal === "inventory" ? "Nome do item" : "Título"}><input name="title" required maxLength={120} className={inputClass} placeholder={modal === "inventory" ? "Ex.: Arroz" : "Ex.: Conta de energia"} /></Field>
          {(modal === "transaction" || modal === "bill") && <Field label="Valor (R$)"><input name="amount" type="number" step="0.01" min="0" required className={inputClass} placeholder="0,00" /></Field>}
          {(modal === "transaction" || modal === "bill" || modal === "inventory") && <Field label="Categoria"><input name="category" className={inputClass} placeholder={modal === "inventory" ? "Alimentos" : "Outros"} /></Field>}
          {modal === "transaction" && <>
            <Field label="Tipo"><select name="type" className={inputClass}><option value="expense">Despesa</option><option value="income">Receita</option></select></Field>
            <Field label="Data"><input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required className={inputClass} /></Field>
          </>}
          {modal === "bill" && <>
            <Field label="Vencimento"><input name="due_date" type="date" required className={inputClass} /></Field>
            <label className="flex items-center gap-2 py-1 text-sm"><input name="recurring" type="checkbox" className="h-4 w-4 accent-[#007AFF]" /> Conta recorrente</label>
          </>}
          {modal === "inventory" && <>
            <div className="grid grid-cols-2 gap-3"><Field label="Quantidade"><input name="quantity" type="number" min="0" step="0.1" defaultValue="0" required className={inputClass} /></Field><Field label="Unidade"><input name="unit" defaultValue="un" required className={inputClass} /></Field></div>
            <Field label="Mínimo para alerta"><input name="min_quantity" type="number" min="0" step="0.1" defaultValue="1" required className={inputClass} /></Field>
          </>}
          {modal === "maintenance" && <>
            <Field label="Tipo de controle"><select name="trigger_type" className={inputClass}><option value="calendar">Por calendário</option><option value="usage">Por uso</option></select></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Meta"><input name="target_value" type="number" min="1" required defaultValue="30" className={inputClass} /></Field><Field label="Unidade"><input name="unit_label" defaultValue="dias" className={inputClass} /></Field></div>
            <Field label="Próxima data (para calendário)"><input name="next_due_date" type="date" className={inputClass} /></Field>
            <Field label="Custo estimado (opcional)"><input name="estimated_cost" type="number" min="0" step="0.01" className={inputClass} placeholder="0,00" /></Field>
          </>}
          <button disabled={busy} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-ios-blue py-3 font-semibold text-white disabled:opacity-50">{busy && <LoaderCircle size={17} className="animate-spin" />} Salvar</button>
        </form>
      </ModalShell>}
    </div>
  );
}

function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return <section className="rounded-2xl bg-white p-4 shadow-card"><div className="mb-2 flex items-center justify-between">{title && <h2 className="font-semibold tracking-tight">{title}</h2>}{action}</div>{children}</section>;
}

function EmptyState({ text }: { text: string }) {
  return <p className="py-4 text-center text-sm text-gray-500">{text}</p>;
}

function SummaryCard({ label, amount, color }: { label: string; amount: number; color: string }) {
  return <div className="min-w-0 rounded-2xl bg-white p-3 shadow-card"><p className="text-xs text-gray-500">{label}</p><p className={`mt-1 truncate text-sm font-bold ${color}`}>{money.format(amount)}</p></div>;
}

function BillRow({ bill, onPay, busy }: { bill: Bill; onPay: () => void; busy: boolean }) {
  return <div className="flex items-center gap-3 border-t border-gray-100 py-3 first:border-0">
    <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${bill.paid ? "bg-green-50 text-ios-green" : "bg-orange-50 text-ios-orange"}`}>{bill.paid ? <Check size={18} /> : <CircleDollarSign size={18} />}</div>
    <div className="min-w-0 flex-1"><p className="truncate font-medium">{bill.title}</p><p className="text-xs text-gray-500">{bill.category} · vence {dateLabel(bill.due_date)}</p></div>
    <div className="text-right"><p className="text-sm font-semibold">{money.format(bill.amount)}</p>{bill.paid ? <p className="text-[11px] text-ios-green">Paga</p> : <button disabled={busy} onClick={onPay} className="mt-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-ios-blue disabled:opacity-50">Pagar</button>}</div>
  </div>;
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (value: T) => void; options: [T, string][] }) {
  return <div className="grid grid-cols-2 rounded-xl bg-[#E4E4E9] p-1">{options.map(([key, label]) => <button key={key} onClick={() => onChange(key)} className={`rounded-lg py-2.5 text-sm font-semibold ${key === value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"}`}>{label}</button>)}</div>;
}

function AISection({ insights, question, setQuestion, onAsk, busy }: { insights: { id: string; content: string; created_at: string }[]; question: string; setQuestion: (value: string) => void; onAsk: () => void; busy: boolean }) {
  return <Card>
    <div className="mb-3 flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-purple-50 text-purple-600"><BrainCircuit size={20} /></div><div><h2 className="font-semibold">Inteligência LarEmDia</h2><p className="text-xs text-gray-500">Dicas para cuidar melhor do orçamento</p></div><Sparkles className="ml-auto text-ios-orange" size={18} /></div>
    <div className="mb-3 space-y-2">{insights.length ? insights.slice(0, 2).map((item) => <div key={item.id} className="rounded-xl bg-[#F8F8FA] p-3 text-sm leading-relaxed text-gray-700">{item.content}<p className="mt-2 text-[11px] text-gray-400">{dateTimeLabel(item.created_at)}</p></div>) : <p className="text-sm text-gray-500">Peça uma dica baseada nas movimentações, no estoque e nas manutenções da família.</p>}</div>
    <form onSubmit={(event) => { event.preventDefault(); onAsk(); }} className="flex gap-2">
      <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Pergunte algo ou gere dicas…" className="min-w-0 flex-1 rounded-xl bg-ios-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-blue-200" />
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
  return { transaction: "Nova movimentação", bill: "Nova conta", inventory: "Adicionar à despensa", maintenance: "Nova manutenção" }[modal];
}

function eventLabel(eventType: string) {
  return {
    washer_cycle_complete: "Ciclo da lava-roupas concluído",
    ac_usage_hours: "Uso do ar-condicionado registrado",
    alexa_add_item: "Item adicionado à lista por comando de voz",
  }[eventType] ?? eventType;
}
