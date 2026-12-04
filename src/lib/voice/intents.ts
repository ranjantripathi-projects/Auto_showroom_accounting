import { z } from "zod";

export const TVS_MODELS = [
  "Apache RTR 160 4V", "Apache RTR 160", "Apache RTR 200 4V", "Apache RTR 310", "Apache RR 310",
  "Raider 125", "Jupiter 125", "Jupiter", "Ntorq 125", "Ntorq", "iQube", "TVS X", "Ronin", "XL100", "Radeon", "Sport", "Star City+", "Zest 110",
] as const;

export const VoiceIntent = z.object({
  intent: z.enum(["PROFIT", "SALES", "COLLECTION", "STOCK", "GST_PAYABLE", "LOW_STOCK", "UNKNOWN"]),
  period: z.object({
    preset: z.enum(["TODAY", "YESTERDAY", "THIS_WEEK", "THIS_MONTH", "LAST_MONTH", "THIS_FY", "MONTH"]),
    month: z.number().int().min(1).max(12).nullable().describe("1-12 when preset is MONTH"),
    year: z.number().int().min(2017).max(2100).nullable(),
  }),
  models: z.array(z.string()).describe("Canonical TVS model names mentioned"),
  itemKeywords: z.array(z.string()).describe("Non-vehicle items, e.g. helmet, bag, battery, oil"),
  paymentModes: z.array(z.enum(["CASH", "UPI", "BANK", "FINANCE"])),
  language: z.enum(["hinglish", "hindi", "english"]),
});
export type VoiceIntent = z.infer<typeof VoiceIntent>;

export interface VoiceCard {
  kind: "kpi" | "table" | "bar";
  title: string;
  kpis?: { label: string; value: string; tone?: "good" | "bad" | "neutral" }[];
  columns?: string[];
  rows?: (string | number)[][];
  bars?: { name: string; value: number }[];
}

export interface VoiceAnswer {
  transcript: string;
  intent: VoiceIntent;
  text: string;
  card: VoiceCard;
  calc: string;
}
