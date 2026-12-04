import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma, getSettings } from "./db";
import { gstr3b } from "./gst";
import { anthropic } from "@/lib/ocr/claudeVision";
import { D, Decimal, inr, inrWords, sum } from "@/lib/money";
import { displayDate, istToday, pad2 } from "@/lib/dates";
import { ruleBasedIntent, normalizeHinglish } from "@/lib/voice/normalize";
import { TVS_MODELS, VoiceIntent, type VoiceAnswer, type VoiceCard } from "@/lib/voice/intents";

// ───────────────────────── Intent router (LLM → validated JSON, never SQL) ─────────────────────────

const ROUTER_SYSTEM = `You convert a TVS two-wheeler dealership owner's spoken question (Hindi, English or Hinglish, possibly mis-transcribed) into a JSON intent.
Vocabulary: munafa/fayda/kamai = profit; bikri/becha = sales; maal/bache/stock = stock; udhaar/finance/EMI = finance; collection/aaya/jama = money received; GST/tax bharna/payable = GST_PAYABLE.
Models must be mapped to these canonical names: ${TVS_MODELS.join(", ")}. "Apache" alone → "Apache".
Periods: aaj=TODAY, kal (in past-tense questions)=YESTERDAY, is hafte=THIS_WEEK, is mahine=THIS_MONTH, pichle mahine=LAST_MONTH, is saal=THIS_FY, a named month=MONTH with month number.
If unsure about the period, use THIS_MONTH. If the question is not about these metrics, intent=UNKNOWN.
The rule-based hint may be wrong; correct it.`;

export async function routeIntent(transcript: string): Promise<VoiceIntent> {
  const hint = ruleBasedIntent(transcript);
  if (!process.env.ANTHROPIC_API_KEY) return hint;
  try {
    const tool: Anthropic.Tool = {
      name: "set_intent", description: "Structured analytics intent",
      input_schema: z.toJSONSchema(VoiceIntent, { target: "draft-7" }) as Anthropic.Tool.InputSchema,
    };
    const res = await anthropic().messages.create({
      model: process.env.INTENT_MODEL ?? "claude-haiku-5-5", max_tokens: 600, temperature: 0, system: ROUTER_SYSTEM,
      tools: [tool], tool_choice: { type: "tool", name: "set_intent" },
      messages: [{ role: "user", content: `Question: "${transcript}"\nNormalised: "${normalizeHinglish(transcript)}"\nRule hint: ${JSON.stringify(hint)}\nToday: ${istToday().toISOString().slice(0, 10)}` }],
    });
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const parsed = VoiceIntent.safeParse(call?.input);
    return parsed.success ? parsed.data : hint;
  } catch {
    return hint;
  }
}

// ───────────────────────── Period resolution (IST) ─────────────────────────

export function resolvePeriod(p: VoiceIntent["period"], today = istToday()) {
  const y = today.getUTCFullYear(), m = today.getUTCMonth(), d = today.getUTCDate();
  const U = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm, dd));
  switch (p.preset) {
    case "TODAY": return { start: U(y, m, d), end: U(y, m, d + 1), label: "Aaj" };
    case "YESTERDAY": return { start: U(y, m, d - 1), end: U(y, m, d), label: "Kal" };
    case "THIS_WEEK": { const dow = (today.getUTCDay() + 6) % 7; return { start: U(y, m, d - dow), end: U(y, m, d + 1), label: "Is hafte" }; }
    case "LAST_MONTH": return { start: U(y, m - 1, 1), end: U(y, m, 1), label: "Pichle mahine" };
    case "THIS_FY": { const fy = m >= 3 ? y : y - 1; return { start: U(fy, 3, 1), end: U(y, m, d + 1), label: `FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}` }; }
    case "MONTH": { const mm = (p.month ?? m + 1) - 1, yy = p.year ?? y; return { start: U(yy, mm, 1), end: U(yy, mm + 1, 1), label: new Date(Date.UTC(yy, mm, 1)).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) }; }
    default: return { start: U(y, m, 1), end: U(y, m, d + 1), label: "Is mahine" };
  }
}

const rangeText = (r: { start: Date; end: Date }) => `${displayDate(r.start)} – ${displayDate(new Date(r.end.getTime() - 86_400_000))}`;
const modelWhere = (models: string[]) => models.length ? { OR: models.map((mm) => ({ model: { contains: mm, mode: "insensitive" as const } })) } : {};

// ───────────────────────── Safe aggregations (read-only Prisma) ─────────────────────────

export async function answer(transcript: string): Promise<VoiceAnswer> {
  const intent = await routeIntent(transcript);
  const r = resolvePeriod(intent.period);
  const en = intent.language === "english";
  const base = { transcript, intent };
  const dateWhere = { invoiceDate: { gte: r.start, lt: r.end }, status: "ISSUED" as const };

  switch (intent.intent) {
    case "PROFIT": {
      const lines = await prisma.saleLineItem.findMany({
        where: { saleInvoice: dateWhere, lineType: { in: ["VEHICLE", "PART_OR_ACCESSORY", "SERVICE_LABOR"] }, ...(intent.models.length ? { vehicle: modelWhere(intent.models) } : {}) },
        select: { lineType: true, lineNetProfit: true, taxableValue: true, vehicle: { select: { model: true } } },
      });
      const buckets = new Map<string, { profit: Decimal; revenue: Decimal; units: number }>();
      for (const l of lines) {
        const key = l.vehicle?.model ?? (l.lineType === "SERVICE_LABOR" ? "Workshop labour" : "Spares & accessories");
        const b = buckets.get(key) ?? { profit: new Decimal(0), revenue: new Decimal(0), units: 0 };
        b.profit = b.profit.plus(D(l.lineNetProfit)); b.revenue = b.revenue.plus(D(l.taxableValue)); b.units += l.vehicle ? 1 : 0;
        buckets.set(key, b);
      }
      const total = sum([...buckets.values()].map((b) => b.profit));
      const rows = [...buckets.entries()].sort((a, b) => b[1].profit.comparedTo(a[1].profit));
      const card: VoiceCard = {
        kind: rows.length > 1 ? "bar" : "kpi", title: `Net profit · ${r.label}`,
        kpis: [{ label: "Net profit", value: inr(total), tone: total.isNegative() ? "bad" : "good" }],
        bars: rows.map(([name, b]) => ({ name, value: Number(b.profit.toFixed(0)) })),
        columns: ["Segment", "Units", "Revenue (taxable)", "Net profit"], rows: rows.map(([n, b]) => [n, b.units || "-", inr(b.revenue), inr(b.profit)]),
      };
      const who = intent.models.length ? intent.models.join(" aur ") : (en ? "all segments" : "sab milake");
      const text = en
        ? `${r.label}, net profit on ${who} is ${inrWords(total).replace("rupaye", "rupees")}.`
        : `${r.label} ${who} pe net munafa ${inrWords(total)} hua.` + (rows.length > 1 ? ` Sabse zyada ${rows[0][0]} se, ${inrWords(rows[0][1].profit)}.` : "");
      return { ...base, text, card, calc: `Showing: ${rangeText(r)} | Taxable value − landed cost | Excludes RTO/Insurance pass-throughs` };
    }

    case "SALES": {
      const inv = await prisma.salesInvoice.findMany({ where: dateWhere, select: { category: true, taxableTotal: true, lines: { where: { lineType: "VEHICLE", ...(intent.models.length ? { vehicle: modelWhere(intent.models) } : {}) }, select: { vehicle: { select: { model: true } } } } } });
      const units = new Map<string, number>();
      inv.forEach((i) => i.lines.forEach((l) => l.vehicle && units.set(l.vehicle.model, (units.get(l.vehicle.model) ?? 0) + 1)));
      const byCat = new Map<string, Decimal>();
      inv.forEach((i) => byCat.set(i.category, (byCat.get(i.category) ?? new Decimal(0)).plus(D(i.taxableTotal))));
      const totalUnits = [...units.values()].reduce((a, b) => a + b, 0);
      const revenue = sum([...byCat.values()]);
      const card: VoiceCard = {
        kind: "bar", title: `Sales · ${r.label}`,
        kpis: [{ label: "Vehicles sold", value: String(totalUnits) }, { label: "Taxable revenue", value: inr(revenue) }],
        bars: [...units.entries()].map(([name, value]) => ({ name, value })),
      };
      const text = en ? `${r.label}: ${totalUnits} vehicles sold, taxable revenue ${inrWords(revenue).replace("rupaye", "rupees")}.`
        : `${r.label} ${totalUnits} gaadiyan biki, total taxable bikri ${inrWords(revenue)}.`;
      return { ...base, text, card, calc: `Showing: ${rangeText(r)} | Taxable value only | Excludes GST, RTO & insurance` };
    }

    case "COLLECTION": {
      const a = await prisma.salesInvoice.aggregate({ where: dateWhere, _sum: { cashAmount: true, upiAmount: true, bankAmount: true, financeAmount: true, grandTotal: true } });
      const cash = D(a._sum.cashAmount), upi = D(a._sum.upiAmount), bank = D(a._sum.bankAmount), fin = D(a._sum.financeAmount);
      const card: VoiceCard = {
        kind: "kpi", title: `Collection · ${r.label}`,
        kpis: [{ label: "Cash", value: inr(cash) }, { label: "UPI", value: inr(upi) }, { label: "Bank/Card", value: inr(bank) }, { label: "Finance (receivable)", value: inr(fin) }],
      };
      const text = en ? `${r.label}: cash ${inrWords(cash).replace("rupaye", "rupees")}, UPI ${inrWords(upi).replace("rupaye", "rupees")}.`
        : `${r.label} cash ${inrWords(cash)} aur UPI ${inrWords(upi)} aaya. Bank se ${inrWords(bank)}, finance se ${inrWords(fin)} aana hai.`;
      return { ...base, text, card, calc: `Showing: ${rangeText(r)} | Includes RTO/insurance collected (cash view) | Issued invoices only` };
    }

    case "STOCK": {
      const veh = await prisma.vehicleInventory.groupBy({ by: ["model"], where: { status: "IN_STOCK", ...modelWhere(intent.models) }, _count: { _all: true } });
      const parts = intent.itemKeywords.length
        ? await prisma.partsAndAccessories.findMany({ where: { OR: intent.itemKeywords.map((k) => ({ name: { contains: k, mode: "insensitive" as const } })) }, select: { name: true, currentStockQty: true } })
        : [];
      const rows: (string | number)[][] = [...veh.map((v) => [v.model, v._count._all]), ...parts.map((p) => [p.name, Number(D(p.currentStockQty).toFixed(0))])];
      const vehTotal = veh.reduce((a, v) => a + v._count._all, 0);
      const partTotal = parts.reduce((a, p) => a + Number(D(p.currentStockQty).toFixed(0)), 0);
      const bits = [
        ...(veh.length ? [en ? `${vehTotal} ${intent.models.join("/") || "vehicles"}` : `${vehTotal} ${intent.models.join(" aur ") || "gaadiyan"}`] : []),
        ...(parts.length ? [en ? `${partTotal} ${intent.itemKeywords.join("/")}` : `${partTotal} ${intent.itemKeywords.join(" aur ")}`] : []),
      ];
      const text = en ? `In stock right now: ${bits.join(", ") || "nothing matching"}.` : `Abhi stock mein ${bits.join(", ") || "kuch nahi"} bache hain.`;
      return { ...base, text, card: { kind: "table", title: "Live stock", columns: ["Item", "Qty"], rows }, calc: `As of now | Vehicles IN_STOCK + spares on hand` };
    }

    case "LOW_STOCK": {
      const all = await prisma.partsAndAccessories.findMany({ select: { name: true, currentStockQty: true, lowStockThreshold: true } });
      const low = all.filter((p) => D(p.currentStockQty).lte(D(p.lowStockThreshold)));
      return {
        ...base,
        text: en ? `${low.length} items are at or below reorder level.` : `${low.length} items reorder level pe ya usse neeche hain.`,
        card: { kind: "table", title: "Low stock", columns: ["Item", "On hand", "Reorder at"], rows: low.map((p) => [p.name, D(p.currentStockQty).toString(), D(p.lowStockThreshold).toString()]) },
        calc: "As of now | On hand ≤ low-stock threshold",
      };
    }

    case "GST_PAYABLE": {
      const period = `${pad2(r.start.getUTCMonth() + 1)}${r.start.getUTCFullYear()}`;
      const s = await gstr3b(period);
      const settings = await getSettings();
      const card: VoiceCard = {
        kind: "table", title: `GSTR-3B · ${period}`,
        columns: ["Head", "Output tax", "ITC", "Cash payable"],
        rows: (["igst", "cgst", "sgst"] as const).map((h) => [h.toUpperCase(), inr(s.outward[h]), inr(s.itc[h]), inr(s.cashPayable[h])]),
        kpis: [{ label: "Net cash payable", value: inr(s.totalCashPayable), tone: "bad" }],
      };
      const text = en ? `Net GST cash payable for ${period.slice(0, 2)}/${period.slice(2)} is ${inrWords(s.totalCashPayable).replace("rupaye", "rupees")}.`
        : `${r.label} ka net GST cash mein ${inrWords(s.totalCashPayable)} bharna hai, ITC adjust karne ke baad.`;
      return { ...base, text, card, calc: `Period ${period} | GSTIN ${settings.gstin} | Verified purchase ITC only | Pass-throughs excluded` };
    }

    default:
      return {
        ...base,
        text: en ? "Sorry, I can answer profit, sales, collection, stock and GST questions." : "Maaf kijiye, main profit, bikri, collection, stock aur GST ke sawaal ka jawab de sakta hoon.",
        card: { kind: "kpi", title: "Try asking", kpis: [{ label: "Example", value: "Is mahine Apache pe kitna munafa hua?" }] },
        calc: "No query executed",
      };
  }
}
