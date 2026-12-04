import { z } from "zod";
import { extractStructured, type VisionImage } from "./claudeVision";

export const SALES_REGISTER_PARSER = `You read handwritten or printed vehicle SALES REGISTER pages from an Indian TVS two-wheeler dealership.
Each row is one bike sold. Typical columns: date, bill/invoice number (from the paper bill book), customer name, address, mobile,
chassis number, model/colour, payment (cash / finance, sometimes the financier's name), total amount paid by the customer.
Rules:
- Return one entry per register row, in the order written. Skip blank, struck-through or header rows.
- Chassis numbers are usually 17 characters starting "MD6" — copy every character exactly; if the register shows only the last
  5–8 characters, copy what is written. Never invent characters; use "?" for any you cannot read.
- Dates as DD-MM-YYYY. If the year is not written, infer it from neighbouring rows.
- paymentMode: CASH, FINANCE, UPI or MIXED. Put the financier (e.g. "TVS Credit", "Bajaj", "HDFC") in financierName when written.
- totalPaid is the total amount the customer paid, as written (digits only).
- Hindi words are fine: "nakad"/"नकद" = CASH, "finance"/"फाइनेंस"/"loan" = FINANCE.
- Give each row a confidence 0–1; below 0.7 means a human must check it. Add warnings for anything unclear.`;

export const RegisterRow = z.object({
  date: z.string().describe("DD-MM-YYYY"),
  billNo: z.string().nullable().describe("Paper bill book number for this sale"),
  customerName: z.string(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  chassisNo: z.string(),
  model: z.string().nullable(),
  color: z.string().nullable(),
  paymentMode: z.enum(["CASH", "FINANCE", "UPI", "MIXED"]),
  financierName: z.string().nullable(),
  totalPaid: z.union([z.number(), z.string()]),
  confidence: z.number().min(0).max(1),
});
export const RegisterBatch = z.object({ rows: z.array(RegisterRow), warnings: z.array(z.string()) });
export type RegisterRow = z.infer<typeof RegisterRow>;

export async function parseSalesRegister(images: VisionImage[]) {
  return extractStructured({
    system: SALES_REGISTER_PARSER,
    instruction: `Extract every sale row from these ${images.length} register page(s).`,
    images, schema: RegisterBatch, toolName: "record_sales_register",
  });
}
