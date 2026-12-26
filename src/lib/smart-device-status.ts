export type SmartDeviceState = {
  code?: string;
  value?: unknown;
};

export type SmartSwitchState = {
  code: string;
  label: string;
  isOn: boolean;
};

function parseBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true" || value === "on") return true;
  if (value === 0 || value === "0" || value === "false" || value === "off") return false;
  return null;
}

export function getSmartSwitches(states: SmartDeviceState[]): SmartSwitchState[] {
  return states.flatMap((state) => {
    if (!state.code || !/^switch(?:_\d+)?$/i.test(state.code)) return [];
    const isOn = parseBoolean(state.value);
    if (isOn === null) return [];
    const channel = state.code.match(/^switch_(\d+)$/i)?.[1];
    return [{
      code: state.code,
      label: channel ? `Interruptor ${channel}` : "Interruptor",
      isOn,
    }];
  });
}
