import { sendNotification, setVapidDetails } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

type NotificationRow = {
  id: string;
  event_key: string;
  title: string;
  body: string;
  url: string;
};

function saoPauloDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function nextDate(date: string) {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + 1);
  return result.toISOString().slice(0, 10);
}

function statusCode(error: unknown) {
  if (!error || typeof error !== "object" || !("statusCode" in error)) return null;
  const code = error.statusCode;
  return typeof code === "number" ? code : null;
}

async function enqueue(
  supabase: SupabaseClient,
  householdId: string,
  notifications: Omit<NotificationRow, "id">[],
) {
  if (!notifications.length) return;
  const { error } = await supabase.from("push_notifications").upsert(
    notifications.map((notification) => ({
      ...notification,
      household_id: householdId,
    })),
    { onConflict: "household_id,event_key", ignoreDuplicates: true },
  );
  if (error) throw error;
}

export async function sendHouseholdNotifications(
  supabase: SupabaseClient,
  householdId: string,
) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  const { data: subscriptions, error: subscriptionsError } = await supabase
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("household_id", householdId);
  if (subscriptionsError) throw subscriptionsError;

  if (!subscriptions?.length) {
    const { error } = await supabase
      .from("push_notifications")
      .update({ sent_at: new Date().toISOString() })
      .eq("household_id", householdId)
      .is("sent_at", null);
    if (error) throw error;
    return { notifications: 0, deliveries: 0 };
  }
  if (!publicKey || !privateKey || !subject) {
    throw new Error("Configure NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT no servidor.");
  }
  setVapidDetails(subject, publicKey, privateKey);

  const today = saoPauloDate(new Date());
  const tomorrow = nextDate(today);
  const pending: Omit<NotificationRow, "id">[] = [];
  const claimedInventoryItems: string[] = [];

  const { data: bills, error: billsError } = await supabase
    .from("bills")
    .select("id,title,due_date")
    .eq("household_id", householdId)
    .eq("paid", false)
    .eq("due_date", tomorrow);
  if (billsError) throw billsError;
  for (const bill of bills ?? []) {
    pending.push({
      event_key: `bill:${bill.id}:${bill.due_date}`,
      title: "Conta vencendo amanhã",
      body: `${bill.title} vence amanhã.`,
      url: "/",
    });
  }

  const { data: inventory, error: inventoryError } = await supabase
    .from("inventory_items")
    .select("id,name,quantity,min_quantity")
    .eq("household_id", householdId);
  if (inventoryError) throw inventoryError;
  for (const item of inventory ?? []) {
    if (Number(item.quantity) > Number(item.min_quantity)) continue;
    const { data: episode, error } = await supabase.rpc("claim_low_stock_notification", {
      target_item_id: item.id,
    });
    if (error) throw error;
    if (typeof episode !== "number") continue;
    claimedInventoryItems.push(item.id);
    pending.push({
      event_key: `stock:${item.id}:${episode}`,
      title: "Estoque baixo",
      body: `${item.name} atingiu o mínimo cadastrado.`,
      url: "/",
    });
  }

  const { data: maintenances, error: maintenanceError } = await supabase
    .from("maintenances")
    .select("id,title,trigger_type,current_value,target_value,unit_label,next_due_date,last_done_at,created_at")
    .eq("household_id", householdId);
  if (maintenanceError) throw maintenanceError;
  for (const maintenance of maintenances ?? []) {
    if (maintenance.trigger_type === "calendar" && maintenance.next_due_date && maintenance.next_due_date <= tomorrow) {
      pending.push({
        event_key: `maintenance:calendar:${maintenance.id}:${maintenance.next_due_date}`,
        title: maintenance.next_due_date < today ? "Manutenção atrasada" : "Manutenção próxima",
        body: `${maintenance.title} ${maintenance.next_due_date < today ? "está atrasada" : "vence em breve"}.`,
        url: "/",
      });
    } else if (
      maintenance.trigger_type === "usage" &&
      Number(maintenance.current_value) >= Number(maintenance.target_value)
    ) {
      pending.push({
        event_key: `maintenance:usage:${maintenance.id}:${maintenance.last_done_at ?? maintenance.created_at}`,
        title: "Manutenção por uso necessária",
        body: `${maintenance.title} atingiu o limite de ${maintenance.target_value} ${maintenance.unit_label}.`,
        url: "/",
      });
    }
  }

  try {
    await enqueue(supabase, householdId, pending);
  } catch (error) {
    if (claimedInventoryItems.length) {
      const { error: resetError } = await supabase
        .from("inventory_items")
        .update({ low_stock_notified: false })
        .in("id", claimedInventoryItems);
      if (resetError) throw new Error(`Não foi possível registrar notificações nem reabrir alertas de estoque: ${resetError.message}`);
    }
    throw error;
  }

  const { data: notifications, error: notificationsError } = await supabase
    .from("push_notifications")
    .select("id,event_key,title,body,url")
    .eq("household_id", householdId)
    .is("sent_at", null)
    .order("created_at")
    .limit(100);
  if (notificationsError) throw notificationsError;

  let deliveryCount = 0;
  const expiredSubscriptions = new Set<string>();
  for (const notification of (notifications ?? []) as NotificationRow[]) {
    const { data: existingDeliveries, error: deliveriesError } = await supabase
      .from("push_notification_deliveries")
      .select("subscription_id")
      .eq("notification_id", notification.id);
    if (deliveriesError) throw deliveriesError;
    const deliveredTo = new Set((existingDeliveries ?? []).map((delivery) => delivery.subscription_id));

    for (const subscription of subscriptions as PushSubscriptionRow[]) {
      if (deliveredTo.has(subscription.id) || expiredSubscriptions.has(subscription.id)) continue;
      try {
        await sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify({ title: notification.title, body: notification.body, url: notification.url }),
          { TTL: 86400 },
        );
      } catch (error) {
        if (statusCode(error) === 404 || statusCode(error) === 410) {
          const { error: deleteError } = await supabase
            .from("push_subscriptions")
            .delete()
            .eq("id", subscription.id);
          if (deleteError) throw deleteError;
          expiredSubscriptions.add(subscription.id);
          continue;
        }
        throw error;
      }

      const { error: insertError } = await supabase
        .from("push_notification_deliveries")
        .insert({ notification_id: notification.id, subscription_id: subscription.id });
      if (insertError) throw insertError;
      deliveryCount += 1;
    }

    const { error: sentError } = await supabase
      .from("push_notifications")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", notification.id)
      .is("sent_at", null);
    if (sentError) throw sentError;
  }

  return { notifications: notifications?.length ?? 0, deliveries: deliveryCount };
}
