export const maintenanceUnitsByType = {
  calendar: ["dias", "meses", "anos"],
  usage: ["horas", "ciclos"],
} as const;

export type MaintenanceTriggerType = keyof typeof maintenanceUnitsByType;
export type MaintenanceUnit = (typeof maintenanceUnitsByType)[MaintenanceTriggerType][number];

const singularMaintenanceUnits: Record<MaintenanceUnit, string> = {
  dias: "dia",
  meses: "mês",
  anos: "ano",
  horas: "hora",
  ciclos: "ciclo",
};

export function defaultMaintenanceTarget(unit: MaintenanceUnit) {
  return unit === "dias" ? 30 : unit === "horas" ? 100 : 1;
}

export function formatMaintenanceValue(value: number, unit: MaintenanceUnit) {
  return `${value} ${value === 1 ? singularMaintenanceUnits[unit] : unit}`;
}

export function calculateNextCalendarDueDate(completedAt: Date, interval: number, unit: MaintenanceUnit) {
  if (!Number.isInteger(interval) || interval < 1) {
    throw new Error("O intervalo de manutenção por calendário deve ser um número inteiro positivo.");
  }
  if (!maintenanceUnitsByType.calendar.some((calendarUnit) => calendarUnit === unit)) {
    throw new Error("A unidade informada não é válida para manutenção por calendário.");
  }

  const [year, month, day] = completedAt.toISOString().slice(0, 10).split("-").map(Number);
  let targetYear = year;
  let targetMonth = month - 1;

  if (unit === "dias") {
    return new Date(Date.UTC(year, month - 1, day + interval)).toISOString().slice(0, 10);
  }
  if (unit === "meses") {
    const targetMonthIndex = month - 1 + interval;
    targetYear = year + Math.floor(targetMonthIndex / 12);
    targetMonth = targetMonthIndex % 12;
  } else {
    targetYear = year + interval;
  }

  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDayOfMonth))).toISOString().slice(0, 10);
}
