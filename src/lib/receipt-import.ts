export const receiptCategories = [
  "Alimentos",
  "Temperos",
  "Bebidas",
  "Limpeza",
  "Lavanderia",
  "Higiene pessoal",
  "Pet",
  "Outros",
] as const;

export const receiptUnits = ["un", "L", "ml", "Kg", "g"] as const;

export type ReceiptCategory = (typeof receiptCategories)[number];
export type ReceiptUnit = (typeof receiptUnits)[number];

export type ReceiptLineExtraction = {
  description: string;
  quantity: number;
  unit: ReceiptUnit;
  unitPrice: number | null;
  lineTotal: number | null;
  category: ReceiptCategory;
  suggestedInventoryId: string | null;
};

export type ReceiptExtraction = {
  merchant: string | null;
  invoiceDate: string | null;
  total: number | null;
  accessKey: string | null;
  items: ReceiptLineExtraction[];
};

export function normalizeNfceAccessKey(value: string | null | undefined) {
  const digits = value?.replace(/\D/g, "") ?? "";
  if (digits.length !== 44 || digits.slice(20, 22) !== "65") return null;

  let weight = 2;
  let sum = 0;
  for (let index = 42; index >= 0; index -= 1) {
    sum += Number(digits[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const remainder = sum % 11;
  const checkDigit = remainder < 2 ? 0 : 11 - remainder;
  return checkDigit === Number(digits[43]) ? digits : null;
}

export function getSefazAmQrDetails(value: string): { accessKey: string | null; url: string | null } {
  const accessKey = normalizeNfceAccessKey(value.match(/(?:^|\D)(\d{44})(?:\D|$)/)?.[1]);
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      url.hostname === "sistemas.sefaz.am.gov.br" &&
      url.pathname.startsWith("/nfceweb/")
    ) {
      return { accessKey, url: url.toString() };
    }
  } catch {
    return { accessKey, url: null };
  }
  return { accessKey, url: null };
}
