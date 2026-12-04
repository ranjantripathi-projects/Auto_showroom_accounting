/**
 * Fuzzy SKU matching for local-supplier bill lines: token-set Jaccard blended with
 * character-trigram Dice, with brand/size normalisation common on Indian bills.
 */
const SYNONYMS: [RegExp, string][] = [
  [/\bhlmt|helmat|helmate\b/g, "helmet"],
  [/\bblk\b/g, "black"],
  [/\bwht\b/g, "white"],
  [/\bstuds\b/g, "studds"],
  [/\bsteel bird\b/g, "steelbird"],
  [/\b(\d+)\s*ml\b/g, "$1ml"],
  [/\b(\d+)\s*(ltr|lt|l)\b/g, "$1l"],
  [/\bbtry|battry\b/g, "battery"],
  [/\boil\b/g, "oil"],
];

export function normalizeName(s: string): string {
  let t = s.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  for (const [re, rep] of SYNONYMS) t = t.replace(re, rep);
  return t.replace(/\s+/g, " ").trim();
}

const tokens = (s: string) => new Set(normalizeName(s).split(" ").filter((x) => x.length > 1));
function trigrams(s: string) {
  const t = `  ${normalizeName(s)} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

export function similarity(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  const inter = [...ta].filter((x) => tb.has(x)).length;
  const jac = ta.size + tb.size === 0 ? 0 : inter / (ta.size + tb.size - inter);
  // containment rewards short bill lines ("Tru4 10w30 1 ltr") fully contained in a long catalogue name
  const contain = Math.min(ta.size, tb.size) === 0 ? 0 : inter / Math.min(ta.size, tb.size);
  const ga = trigrams(a), gb = trigrams(b);
  const gi = [...ga].filter((x) => gb.has(x)).length;
  const dice = (2 * gi) / (ga.size + gb.size || 1);
  return 0.45 * contain + 0.25 * jac + 0.3 * dice;
}

export interface SkuCandidate { id: string; sku: string; name: string; aliases: string[] }

export function bestSkuMatch(description: string, candidates: SkuCandidate[], threshold = 0.55) {
  let best: { candidate: SkuCandidate; score: number } | null = null;
  for (const c of candidates) {
    const score = Math.max(similarity(description, c.name), ...c.aliases.map((al) => similarity(description, al)), description.toUpperCase().includes(c.sku.toUpperCase()) ? 1 : 0);
    if (!best || score > best.score) best = { candidate: c, score };
  }
  return best && best.score >= threshold ? best : null;
}
