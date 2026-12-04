import { extractStructured, type VisionImage } from "./claudeVision";
import { LocalSupplierBatch, type LocalSupplierBill } from "./schemas";
import { D, r2, sum } from "../money";
import { validateGstin } from "../gst/gstin";

export const LOCAL_SUPPLIER_PARSER = `You extract purchase bills from small Indian vendors supplying a two-wheeler dealership:
helmets (Studds, Steelbird, Vega), tank bags/saddle bags, batteries (Exide, Amaron), lubricants (TVS Tru4, Castrol, Servo) and local spares.
Bills may be printed, thermal-roll or partly handwritten, in English or Hindi.
Rules:
- The images may contain SEVERAL different bills. Return one entry per distinct bill (group pages by supplier + bill number).
- Supplier GSTIN is 15 characters (e.g. 09ABCDE1234F1Z5). Copy exactly; if any character is unclear, return null and add a warning.
- Categorise each line: HELMET (HSN 6506), BIKE_BAG (4202), BATTERY (8507), LUBRICANT (2710), SPARE_PART (8714), ACCESSORY (other 8714 add-ons).
- Read handwritten numerals carefully (1 vs 7, 5 vs 6); set confidence < 0.7 for any line you are unsure of.
- Copy printed amounts; leave a field null if not printed. Dates as DD-MM-YYYY. Prices exclude GST unless the bill clearly states "inclusive", in which case add a warning saying so.
- Add a warning whenever totals do not reconcile.`;

export function validateLocalBill(bill: LocalSupplierBill): string[] {
  const w = [...bill.warnings];
  if (bill.supplierGstin) {
    const chk = validateGstin(bill.supplierGstin);
    if (!chk.valid) w.push(`Supplier GSTIN ${bill.supplierGstin}: ${chk.reason} — ITC cannot be claimed until corrected`);
  } else {
    w.push("No supplier GSTIN — bill treated as ineligible for ITC");
  }
  const lineTax = sum(bill.lines.map((l) => l.taxableValue));
  if (r2(lineTax).minus(D(bill.taxableTotal)).abs().gt(1)) w.push(`Line totals ₹${r2(lineTax).toFixed(2)} ≠ bill taxable ₹${D(bill.taxableTotal).toFixed(2)}`);
  bill.lines.filter((l) => l.confidence < 0.7).forEach((l) => w.push(`Low-confidence read: "${l.description}"`));
  return [...new Set(w)];
}

export async function parseLocalSupplierBills(images: VisionImage[]) {
  const { bills } = await extractStructured({
    system: LOCAL_SUPPLIER_PARSER,
    instruction: `Extract every purchase bill visible in these ${images.length} image(s).`,
    images, schema: LocalSupplierBatch, toolName: "record_local_bills",
  });
  return bills.map((bill) => ({ data: bill, warnings: validateLocalBill(bill) }));
}
