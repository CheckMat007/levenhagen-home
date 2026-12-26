import { TuyaContext } from "@tuya/tuya-connector-nodejs";

type TuyaDevice = {
  id?: string;
  device_id?: string;
  name?: string;
  category?: string;
  product_name?: string;
  online?: boolean;
  status?: unknown;
};

function normalizeStatus(status: unknown) {
  if (!Array.isArray(status)) return [];
  return status.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object" || !("code" in entry) || typeof entry.code !== "string") return [];
    return [{ code: entry.code, value: "value" in entry ? entry.value : null }];
  });
}

export async function syncTuyaDevices(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  householdId: string,
) {
  const baseUrl = process.env.TUYA_BASE_URL?.trim();
  const accessKey = process.env.TUYA_ACCESS_ID?.trim();
  const secretKey = process.env.TUYA_ACCESS_SECRET?.trim();
  const userId = process.env.TUYA_USER_ID?.trim();
  if (!baseUrl || !accessKey || !secretKey || !userId) {
    throw new Error("Configure TUYA_BASE_URL, TUYA_ACCESS_ID, TUYA_ACCESS_SECRET e TUYA_USER_ID no servidor.");
  }

  const tuya = new TuyaContext({ baseUrl, accessKey, secretKey });
  const response = await tuya.request<TuyaDevice[]>({
    method: "GET",
    path: `/v1.0/users/${encodeURIComponent(userId)}/devices`,
  });
  if (!response.success || !Array.isArray(response.result)) {
    throw new Error(response.msg || "A Tuya não retornou uma lista válida de dispositivos.");
  }

  const syncedAt = new Date().toISOString();
  const devices = response.result.map((device) => {
    const externalId = device.id ?? device.device_id;
    if (!externalId) throw new Error("A resposta da Tuya contém um aparelho sem identificador.");
    return {
      household_id: householdId,
      provider: "tuya",
      external_id: externalId,
      name: device.name?.trim() || device.product_name?.trim() || "Dispositivo Smart Life",
      device_category: device.category ?? null,
      online: typeof device.online === "boolean" ? device.online : null,
      state: normalizeStatus(device.status),
      metadata: { product_name: device.product_name ?? null },
      last_synced_at: syncedAt,
      updated_at: syncedAt,
    };
  });

  if (devices.length) {
    const { error } = await supabase
      .from("smart_devices")
      .upsert(devices, { onConflict: "household_id,provider,external_id" });
    if (error) throw error;
  }

  return { synced: devices.length, devices };
}
