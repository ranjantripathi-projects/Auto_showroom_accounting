import { TVS_MODELS, type VoiceIntent } from "./intents";

/**
 * Deterministic Hinglish/Hindi normaliser + rule-based intent parser.
 * Runs before the LLM router (as a hint) and fully replaces it when the LLM is unavailable.
 */
const DEVANAGARI_MAP: [RegExp, string][] = [
  [/मुनाफ़?ा|मुनाफा|फायदा|फ़ायदा|कमाई/g, " profit "],
  [/बिक्री|बिका|बिके|बेचा|सेल/g, " sales "],
  [/स्टॉक|माल|बचे|बचा|बाकी/g, " stock "],
  [/कैश|नकद|नगद/g, " cash "],
  [/यूपीआई/g, " upi "],
  [/जीएसटी|टैक्स/g, " gst "],
  [/आज/g, " aaj "],
  [/कल/g, " kal "],
  [/इस महीने|इस माह/g, " is mahine "],
  [/पिछले महीने/g, " pichle mahine "],
  [/हेलमेट/g, " helmet "],
  [/अपाचे/g, " apache "], [/रेडर|राइडर/g, " raider "], [/जुपिटर|ज्यूपिटर/g, " jupiter "], [/एनटॉर्क|एनटॉर्क्यू/g, " ntorq "],
  [/आईक्यूब|आई क्यूब/g, " iqube "], [/रोनिन/g, " ronin "],
];

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, janvari: 1, february: 2, feb: 2, farvari: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, mai: 5,
  june: 6, jun: 6, joon: 6, july: 7, jul: 7, julai: 7, august: 8, aug: 8, agast: 8, september: 9, sep: 9, sept: 9, sitambar: 9,
  october: 10, oct: 10, aktubar: 10, november: 11, nov: 11, navambar: 11, december: 12, dec: 12, disambar: 12,
};

export function normalizeHinglish(input: string): string {
  let t = input.toLowerCase();
  for (const [re, rep] of DEVANAGARI_MAP) t = t.replace(re, rep);
  return t
    .replace(/\bmunafa+\b|\bfayda\b|\bkamai\b|\bmargin\b/g, " profit ")
    .replace(/\bbikri\b|\bbiki\b|\bbike\s+bik[ei]\b|\bbecha\b|\bbeche\b|\bsale\b/g, " sales ")
    .replace(/\bmaal\b|\bbache\b|\bbacha\b|\bbaaki\b|\binventory\b/g, " stock ")
    .replace(/\bnakad\b|\bnaqad\b/g, " cash ")
    .replace(/\budhaar\b|\bloan\b|\bemi\b/g, " finance ")
    .replace(/\btax\b|\bjiesti\b/g, " gst ")
    .replace(/\bn\s?torq\b|\bentorq\b|\bentork\b/g, " ntorq ")
    .replace(/\bi\s?cube\b|\bi\s?qube\b|\baai\s?cube\b/g, " iqube ")
    .replace(/\brtr\b/g, " rtr ")
    .replace(/\s+/g, " ")
    .trim();
}

const has = (t: string, ...words: string[]) => words.some((w) => new RegExp(`\\b${w}\\b`).test(t));

export function detectModels(t: string): string[] {
  const out: string[] = [];
  if (has(t, "apache")) {
    if (/310/.test(t)) out.push("Apache RTR 310");
    else if (/200/.test(t)) out.push("Apache RTR 200 4V");
    else if (/160/.test(t)) out.push("Apache RTR 160");
    else out.push("Apache");
  }
  if (has(t, "raider")) out.push("Raider 125");
  if (has(t, "jupiter")) out.push("Jupiter");
  if (has(t, "ntorq")) out.push("Ntorq");
  if (has(t, "iqube")) out.push("iQube");
  if (has(t, "ronin")) out.push("Ronin");
  if (/\bxl\s?100\b|\bxl\b/.test(t)) out.push("XL100");
  if (/\btvs x\b/.test(t)) out.push("TVS X");
  if (has(t, "radeon")) out.push("Radeon");
  return out.filter((m) => m === "Apache" || (TVS_MODELS as readonly string[]).some((c) => c.startsWith(m)));
}

const ITEM_WORDS = ["helmet", "bag", "battery", "oil", "tyre", "tire", "chain", "brake", "seat cover", "guard", "mirror", "plug", "filter"];

export function ruleBasedIntent(raw: string, now = new Date()): VoiceIntent {
  const t = normalizeHinglish(raw);
  const english = !/\b(kitna|kitne|kya|hai|hua|aaya|batao|bache|mahine|aaj|ka|ki|ke|pe|mein)\b/.test(t) && !/[ऀ-ॿ]/.test(raw);
  const hindi = /[ऀ-ॿ]/.test(raw);

  let intent: VoiceIntent["intent"] = "UNKNOWN";
  if (has(t, "gst") && has(t, "payable", "bharna", "dena", "net", "liability", "3b")) intent = "GST_PAYABLE";
  else if (has(t, "gst")) intent = "GST_PAYABLE";
  else if (has(t, "profit")) intent = "PROFIT";
  else if (/low stock|khatam|reorder|kam stock/.test(t)) intent = "LOW_STOCK";
  else if (has(t, "stock")) intent = "STOCK";
  else if (has(t, "collection", "cash", "upi", "aaya", "jama", "received", "finance")) intent = "COLLECTION";
  else if (has(t, "sales", "sold", "revenue", "turnover")) intent = "SALES";

  let preset: VoiceIntent["period"]["preset"] = "THIS_MONTH";
  let month: number | null = null;
  let year: number | null = null;
  if (has(t, "aaj", "today")) preset = "TODAY";
  else if (has(t, "kal", "yesterday")) preset = "YESTERDAY";
  else if (/is hafte|this week|is week/.test(t)) preset = "THIS_WEEK";
  else if (/pichle mahine|last month|previous month/.test(t)) preset = "LAST_MONTH";
  else if (/is saal|this year|financial year|\bfy\b/.test(t)) preset = "THIS_FY";
  else {
    const m = Object.keys(MONTHS).find((k) => has(t, k));
    if (m) {
      preset = "MONTH"; month = MONTHS[m];
      const y = t.match(/\b(20\d{2})\b/);
      year = y ? Number(y[1]) : (month > now.getMonth() + 1 ? now.getFullYear() - 1 : now.getFullYear());
    }
  }

  const paymentModes = (["cash", "upi", "bank", "finance"] as const).filter((m) => has(t, m)).map((m) => m.toUpperCase() as "CASH");
  return {
    intent, period: { preset, month, year }, models: detectModels(t),
    itemKeywords: ITEM_WORDS.filter((w) => t.includes(w)), paymentModes,
    language: hindi ? "hindi" : english ? "english" : "hinglish",
  };
}
