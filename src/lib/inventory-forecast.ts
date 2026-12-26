export type InventoryForecastSource = {
  id: string;
  name: string;
  category: string;
  quantity: number | string;
  min_quantity: number | string;
  unit: string;
  avg_days_per_unit: number | string | null;
};

export type InventoryForecast = InventoryForecastSource & {
  daysUntilEmpty: number | null;
};

export function getInventoryForecast(items: InventoryForecastSource[]): InventoryForecast[] {
  return items
    .map((item) => {
      const quantity = Number(item.quantity);
      const daysPerUnit = Number(item.avg_days_per_unit);
      const daysUntilEmpty =
        Number.isFinite(quantity) && quantity >= 0 && Number.isFinite(daysPerUnit) && daysPerUnit > 0
          ? Math.ceil(quantity * daysPerUnit)
          : null;
      return { ...item, daysUntilEmpty };
    })
    .sort((left, right) => (left.daysUntilEmpty ?? Infinity) - (right.daysUntilEmpty ?? Infinity));
}

export function getUpcomingRestockForecast(items: InventoryForecastSource[]): InventoryForecast[] {
  return getInventoryForecast(items).filter(
    (item) =>
      item.daysUntilEmpty !== null &&
      item.daysUntilEmpty <= 14 &&
      Number(item.quantity) > Number(item.min_quantity),
  );
}
