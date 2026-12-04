/**
 * Default GST slabs (GST 2.0, effective 22-Sep-2025). These seed the configurable HsnRate table;
 * the app always reads the DB table at runtime so rates can be changed from Settings.
 */
export type HsnSeed = {
  code: string;
  description: string;
  rate: number;
  uqc: "NOS" | "OTH" | "LTR" | "PCS";
  isService?: boolean;
  variantKey?: string;
};

export const DEFAULT_HSN_RATES: HsnSeed[] = [
  { code: "8711", variantKey: "PETROL_LE_350", description: "Motorcycles/scooters (petrol) up to 350cc", rate: 18, uqc: "NOS" },
  { code: "8711", variantKey: "PETROL_GT_350", description: "Motorcycles (petrol) above 350cc", rate: 40, uqc: "NOS" },
  { code: "8711", variantKey: "EV", description: "Electric two-wheelers", rate: 5, uqc: "NOS" },
  { code: "8714", description: "Parts & accessories of two-wheelers", rate: 18, uqc: "NOS" },
  { code: "6506", description: "Safety headgear (helmets)", rate: 18, uqc: "NOS" },
  { code: "4202", description: "Bags, tank bags & luggage", rate: 18, uqc: "NOS" },
  { code: "8507", description: "Electric accumulators (batteries)", rate: 18, uqc: "NOS" },
  { code: "2710", description: "Engine oil / lubricants", rate: 18, uqc: "LTR" },
  { code: "998729", description: "Maintenance & repair of motorcycles (labour)", rate: 18, uqc: "OTH", isService: true },
];

export type FuelKind = "PETROL" | "EV";

/** Variant key for HSN 8711 rate lookup. */
export function vehicleVariantKey(fuel: FuelKind, engineCc: number | null | undefined): string {
  if (fuel === "EV") return "EV";
  return (engineCc ?? 0) > 350 ? "PETROL_GT_350" : "PETROL_LE_350";
}

/** Fallback used only when the DB has no row (e.g. unit tests). */
export function defaultVehicleRate(fuel: FuelKind, engineCc: number | null | undefined): number {
  const key = vehicleVariantKey(fuel, engineCc);
  return DEFAULT_HSN_RATES.find((r) => r.code === "8711" && r.variantKey === key)!.rate;
}

export const isServiceCode = (code: string | null | undefined) => !!code && code.startsWith("99");
export const uqcFor = (code: string | null | undefined) =>
  isServiceCode(code) ? "OTH" : (DEFAULT_HSN_RATES.find((r) => r.code === code)?.uqc ?? "NOS");

export const UQC_LABEL: Record<string, string> = {
  NOS: "NOS-NUMBERS",
  OTH: "OTH-OTHERS",
  LTR: "LTR-LITRES",
  PCS: "PCS-PIECES",
};
