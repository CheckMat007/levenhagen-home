import { createHash, createHmac, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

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

function getSignature(
  method: string,
  path: string,
  accessId: string,
  secret: string,
  accessToken?: string,
) {
  const timestamp = Date.now().toString();
  const nonce = randomUUID().replaceAll("-", "");
  const bodyHash = createHash("sha256").update("").digest("hex");
  const stringToSign = `${method}\n${bodyHash}\n\n${path}`;
  const message = `${accessId}${accessToken ?? ""}${timestamp}${nonce}${stringToSign}`;
  const signature = createHmac("sha256", secret).update(message).digest("hex").toUpperCase();
  return {
    client_id: accessId,
    t: timestamp,
    nonce,
    sign_method: "HMAC-SHA256",
    sign: signature,
    ...(accessToken ? { access_token: accessToken } : {}),
  };
}

async function requestTuya<T>(
  baseUrl: string,
  accessId: string,
  secret: string,
  path: string,
  accessToken?: string,
): Promise<T> {
  const headers = getSignature("GET", path, accessId, secret, accessToken);
  const response = await fetch(new URL(path, baseUrl), {
    method: "GET",
    headers,
    cache: "no-store",
  });
  const result = await response.json() as { success?: unknown; msg?: unknown; result?: T };
  if (!response.ok || result.success !== true) {
    throw new Error(typeof result.msg === "string" ? result.msg : "A Tuya Cloud rejeitou a solicitação.");
  }
  return result.result as T;
}

export async function syncTuyaDevices(
  supabase: SupabaseClient,
  householdId: string,
) {
  const baseUrl = process.env.TUYA_BASE_URL?.trim();
  const accessKey = process.env.TUYA_ACCESS_ID?.trim();
  const secretKey = process.env.TUYA_ACCESS_SECRET?.trim();
  const userId = process.env.TUYA_USER_ID?.trim();
  if (!baseUrl || !accessKey || !secretKey || !userId) {
    throw new Error("Configure TUYA_BASE_URL, TUYA_ACCESS_ID, TUYA_ACCESS_SECRET e TUYA_USER_ID no servidor.");
  }
  const endpoint = new URL(baseUrl);
  const allowedHosts = new Set([
    "openapi.tuyaus.com",
    "openapi.tuyaeu.com",
    "openapi.tuyacn.com",
    "openapi.tuyain.com",
    "openapi.tuyasa.com",
  ]);
  if (endpoint.protocol !== "https:" || !allowedHosts.has(endpoint.hostname) || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) {
    throw new Error("TUYA_BASE_URL precisa ser o endpoint HTTPS de região fornecido pelo projeto Tuya Cloud.");
  }

  const tokenResult = await requestTuya<{ access_token?: string }>(
    endpoint.origin,
    accessKey,
    secretKey,
    "/v1.0/token?grant_type=1",
  );
  if (typeof tokenResult?.access_token !== "string" || !tokenResult.access_token) {
    throw new Error("A Tuya Cloud não retornou um token de acesso válido.");
  }
  const devicesResult = await requestTuya<TuyaDevice[]>(
    endpoint.origin,
    accessKey,
    secretKey,
    `/v1.0/users/${encodeURIComponent(userId)}/devices`,
    tokenResult.access_token,
  );
  if (!Array.isArray(devicesResult)) {
    throw new Error("A Tuya Cloud não retornou uma lista válida de dispositivos.");
  }

  const syncedAt = new Date().toISOString();
  const devices = devicesResult.map((device) => {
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
