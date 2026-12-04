import { extractStructured, type VisionImage } from "./claudeVision";
import { TvsOemInvoice } from "./schemas";
import { D, r2, sum } from "../money";

export const TVS_OEM_PARSER = `You are an invoice-extraction engine for an Indian TVS Motor Company two-wheeler dealership.
You read TVS Motor Company Ltd. tax invoices issued to dealers (vehicle dispatch invoices and genuine spare-parts invoices).
Rules:
- Pages may arrive out of order and a single invoice can span several pages; merge them into ONE invoice.
- Each vehicle appears as its own line with Model, Variant, Colour, Chassis/VIN (17 chars, usually starts with "MD6" or "MD626"), Engine/Motor No., HSN 8711.
- EVs (iQube, TVS X) are fuelType EV; everything else PETROL. Put engineCc if printed or well-known for the model (Apache RTR 160 4V = 159.7, Raider 125 = 124.8, Jupiter 110 = 113.3, Ntorq 125 = 124.8, Ronin = 225.9, XL100 = 99.7, Apache RTR 310 = 312.12).
- Spare parts lines (HSN 8714 etc.) go into "parts".
- Copy chassis and engine numbers character-by-character. Never guess a character: if one is unreadable, put "?" in its place and add a warning.
- Amounts: copy printed values; do not compute values that are not printed except when obviously a sum. Use null when absent.
- Freight / transit insurance lines go into freightCharges / transitInsurance, not into vehicles.
- Dates as DD-MM-YYYY.
- Add a warning if line totals do not reconcile with the invoice totals.`;

const CHASSIS_RE = /^[A-HJ-NPR-Z0-9]{17}$/; // ISO 3779: no I, O, Q
const ENGINE_RE = /^[A-Z0-9]{6,17}$/;

export interface OemValidation {
  warnings: string[];
  invalidChassis: string[];
  invalidEngine: string[];
}

export function validateOem(inv: TvsOemInvoice): OemValidation {
  const warnings: string[] = [...inv.warnings];
  const invalidChassis: string[] = [];
  const invalidEngine: string[] = [];
  const seen = new Set<string>();
  for (const v of inv.vehicles) {
    const ch = v.chassisNo.replace(/\s/g, "").toUpperCase();
    if (!CHASSIS_RE.test(ch)) { invalidChassis.push(ch); warnings.push(`Chassis "${ch}" is not a valid 17-character VIN`); }
    if (seen.has(ch)) warnings.push(`Chassis ${ch} appears twice on this invoice`);
    seen.add(ch);
    const en = (v.engineNo ?? "").replace(/\s/g, "").toUpperCase();
    if (!ENGINE_RE.test(en)) { invalidEngine.push(en); warnings.push(`Engine/motor no. "${en}" looks invalid for ${ch}`); }
    if (v.hsnCode !== "8711") warnings.push(`Vehicle ${v.model} has HSN ${v.hsnCode}; expected 8711`);
  }
  const lineTaxable = sum([...inv.vehicles.map((v) => v.taxableValue), ...inv.parts.map((p) => p.taxableValue), inv.freightCharges ?? 0, inv.transitInsurance ?? 0]);
  if (r2(lineTaxable).minus(D(inv.taxableTotal)).abs().gt(2)) {
    warnings.push(`Line taxable values (₹${r2(lineTaxable).toFixed(2)}) do not reconcile with invoice taxable total (₹${D(inv.taxableTotal).toFixed(2)})`);
  }
  return { warnings: [...new Set(warnings)], invalidChassis, invalidEngine };
}

export async function parseTvsOemInvoice(images: VisionImage[]) {
  const data = await extractStructured({
    system: TVS_OEM_PARSER,
    instruction: `Extract this TVS Motor Company invoice (${images.length} page image(s)).`,
    images, schema: TvsOemInvoice, toolName: "record_tvs_oem_invoice",
  });
  return { data, validation: validateOem(data) };
}
