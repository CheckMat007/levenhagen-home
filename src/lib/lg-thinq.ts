import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { processSmartEvent } from "@/lib/smart-home";

type JsonRecord = Record<string, unknown>;

type LGThinQConfig = {
  accessToken: string;
  apiKey: string;
  clientId: string;
  countryCode: string;
  region: "aic" | "eic" | "kic";
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(record: JsonRecord, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function getConfig(): LGThinQConfig | null {
  const accessToken = process.env.LG_THINQ_ACCESS_TOKEN?.trim();
  const apiKey = process.env.LG_THINQ_API_KEY?.trim();
  const clientId = process.env.LG_THINQ_CLIENT_ID?.trim();
  const countryCode = (process.env.LG_THINQ_COUNTRY_CODE ?? "").trim().toUpperCase();
  const region = (process.env.LG_THINQ_API_REGION ?? "").trim().toLowerCase();
  if (!accessToken && !apiKey && !clientId && !countryCode && !region) return null;
  if (!accessToken || !apiKey || !clientId || !countryCode || !region) {
    throw new Error("Configure LG_THINQ_ACCESS_TOKEN, LG_THINQ_API_KEY, LG_THINQ_CLIENT_ID, LG_THINQ_COUNTRY_CODE e LG_THINQ_API_REGION.");
  }
  if (!/^[A-Z]{2}$/.test(countryCode)) throw new Error("LG_THINQ_COUNTRY_CODE deve conter o código de duas letras da conta LG, por exemplo BR.");
  if (region !== "aic" && region !== "eic" && region !== "kic") {
    throw new Error("LG_THINQ_API_REGION deve ser aic, eic ou kic.");
  }

  return {
    accessToken,
    apiKey,
    clientId,
    countryCode,
    region,
  };
}

async function thinQRequest(config: LGThinQConfig, endpoint: string): Promise<unknown> {
  const response = await fetch(`https://api-${config.region}.lgthinq.com/${endpoint}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "x-country": config.countryCode,
      "x-message-id": randomBytes(16).toString("base64url"),
      "x-client-id": config.clientId,
      "x-api-key": config.apiKey,
      "x-service-phase": "OP",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`A API LG ThinQ retornou uma resposta inválida (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const apiError = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const message = apiError ? getString(apiError, "message") : null;
    throw new Error(message ?? `A API LG ThinQ recusou a consulta (HTTP ${response.status}).`);
  }
  if (!isRecord(payload) || !("response" in payload)) {
    throw new Error("A resposta da API LG ThinQ não contém o campo esperado.");
  }
  return payload.response;
}

function findCurrentState(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findCurrentState(entry);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;

  for (const [key, nested] of Object.entries(value)) {
    if (key.replace(/[_-]/g, "").toLowerCase() === "currentstate" &&
      (typeof nested === "string" || typeof nested === "number")) {
      return String(nested);
    }
  }
  for (const nested of Object.values(value)) {
    const found = findCurrentState(nested);
    if (found) return found;
  }
  return null;
}

function flattenState(value: unknown, path = "", result: { code: string; value: unknown }[] = []) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => flattenState(entry, `${path}[${index}]`, result));
  } else if (isRecord(value)) {
    for (const [key, nested] of Object.entries(value)) {
      flattenState(nested, path ? `${path}.${key}` : key, result);
    }
  } else if (path && value !== null && value !== undefined) {
    result.push({ code: path, value });
  }
  return result;
}

function getPreviousCurrentState(state: unknown) {
  if (Array.isArray(state)) {
    const entry = state.find((value) =>
      isRecord(value) && value.code === "runState.currentState",
    );
    if (isRecord(entry) && (typeof entry.value === "string" || typeof entry.value === "number")) {
      return String(entry.value);
    }
  }
  return findCurrentState(state);
}

function isCycleActive(value: string | null) {
  if (!value) return false;
  return /(^|[_\s-])(RUNNING|WASHING|RINSING|SPINNING|DRYING)([_\s-]|$)/.test(value.toUpperCase());
}

function isCycleComplete(value: string | null) {
  if (!value) return false;
  return /(^|[_\s-])(COMPLETE|COMPLETED|FINISH|FINISHED|DONE)([_\s-]|$)/.test(value.toUpperCase());
}

export async function syncLGWasherDevices(supabase: SupabaseClient, householdId: string) {
  const config = getConfig();
  if (!config) return { configured: false, synced: 0, completedCycles: 0 };

  const deviceList = await thinQRequest(config, "devices");
  if (!Array.isArray(deviceList)) throw new Error("A API LG ThinQ não retornou uma lista de dispositivos.");

  const washers = deviceList.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const id = getString(entry, "deviceId", "device_id", "id");
    const deviceType = getString(entry, "deviceType", "device_type", "type");
    if (!id || !deviceType?.toUpperCase().includes("WASHER")) return [];
    return [{ entry, id, deviceType }];
  });

  let completedCycles = 0;
  const syncedAt = new Date().toISOString();
  for (const washer of washers) {
    const status = await thinQRequest(config, `devices/${encodeURIComponent(washer.id)}/state`);
    const currentState = findCurrentState(status);
    const state = flattenState(status)
      .filter((entry) => entry.code !== "runState.currentState" && !entry.code.endsWith(".runState.currentState"))
      .slice(0, 79);
    if (currentState) state.unshift({ code: "runState.currentState", value: currentState });

    const { data: previousDevice, error: previousError } = await supabase
      .from("smart_devices")
      .select("state")
      .eq("household_id", householdId)
      .eq("provider", "lg_thinq")
      .eq("external_id", washer.id)
      .maybeSingle();
    if (previousError) throw previousError;

    const previousState = getPreviousCurrentState(previousDevice?.state);
    if (isCycleActive(previousState) && isCycleComplete(currentState)) {
      await processSmartEvent(supabase, householdId, "washer_cycle_complete", {
        device_id: washer.id,
        previous_state: previousState,
        current_state: currentState,
      }, "lg_thinq");
      completedCycles += 1;
    }

    const onlineValue = washer.entry.online ?? washer.entry.isOnline;
    const { error: saveError } = await supabase.from("smart_devices").upsert({
      household_id: householdId,
      provider: "lg_thinq",
      external_id: washer.id,
      name: getString(washer.entry, "alias", "deviceName", "device_name", "name") ?? "Lava-roupas LG",
      device_category: washer.deviceType,
      online: typeof onlineValue === "boolean" ? onlineValue : null,
      state,
      metadata: {
        model_name: getString(washer.entry, "modelName", "model_name"),
      },
      last_synced_at: syncedAt,
      updated_at: syncedAt,
    }, { onConflict: "household_id,provider,external_id" });
    if (saveError) throw saveError;
  }

  return { configured: true, synced: washers.length, completedCycles };
}
