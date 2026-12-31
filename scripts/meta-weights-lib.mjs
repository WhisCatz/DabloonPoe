/**
 * Pure, dependency-free library for DabloonPoe's league meta stat-weighting pipeline.
 *
 * Provides:
 * - Mod key normalization & roll-quality weighting from `src/data/mod-data.json`
 * - Adaptive GGG Trade2 rate-limit header parsing (`x-rate-limit-ip` / `x-rate-limit-ip-state`)
 * - Listing hygiene (currency normalization, seller deduplication, `indexed` age decay)
 * - Three scoring models for offline benchmarking & production refresh:
 *     1. `scoreBaseline`        (legacy binary lift cutoffs)
 *     2. `scoreEmpiricalBayes`  (weighted Empirical Bayes smoothed log-odds)
 *     3. `scoreRidgeLogPrice`   (weighted L2-regularized Ridge regression on log(price) with ilvl & extra_sockets controls)
 * - Leak-free seller-grouped train/test splitting & held-out evaluation metrics
 */

export const RANK_ORDER = { "S+": 5, S: 4, A: 3, B: 2, C: 1, ignore: 0 };
export const RANK_SCORE = { "S+": 200, S: 150, A: 100, B: 60, C: 25, ignore: 0 };

export const DEFAULT_CURRENCY_RATES = {
  exalted: 1,
  ex: 1,
  chaos: 1,
  alch: 0.2,
  alchemy: 0.2,
  regal: 0.2,
  vaal: 1,
  annul: 15,
  divine: 120,
  div: 120,
  mirror: 120000,
};

const TWO_SOCKET_CLASSES = new Set([
  "Body Armours",
  "Bows",
  "Crossbows",
  "Quarterstaves",
  "Two Hand Maces",
  "Two Hand Swords",
  "Two Hand Axes",
  "Staves",
  "Talismans",
]);

const ZERO_SOCKET_CLASSES = new Set(["Amulets", "Rings", "Belts", "Quivers", "Jewels"]);

/** Strips PoE2 Trade2 hyperlink markup (`[Resistances|Lightning Resistance]` -> `Lightning Resistance`, `[Evasion]` -> `Evasion`). */
export const stripTradeMarkup = (text) =>
  String(text ?? "")
    .replace(/\[[^|\]]*\|([^\]]+)\]/g, "$1")
    .replace(/\[([^\]]+)\]/g, "$1");

/** Extracts clean mod text from either a plain string or a PoE2 Trade2 mod object (`{ description, ... }`). */
export const modLineText = (mod) =>
  stripTradeMarkup(typeof mod === "string" ? mod : (mod?.description ?? "")).trim();

export const displayText = (text) =>
  stripTradeMarkup(text)
    .replace(/[+-]?\d+(?:\.\d+)?\([+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\)/g, "#")
    .replace(/[+-]?\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, "#")
    .replace(/\n/g, " / ");

export const ruleKey = (text) => displayText(text).toLowerCase().trim();

/**
 * Extracts all numeric values from a mod line (or template).
 * For ranges like `(5-8)`, extracts `[5, 8]`; for rolled lines like `+32 to Strength`, extracts `[32]`.
 */
export function extractNumbers(text) {
  const matches = stripTradeMarkup(text).match(/\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number).filter(Number.isFinite) : [];
}

/**
 * Returns all known explicit/fractured/desecrated mod keys for equipment (`item`), jewels (`misc`),
 * desecrated mods, and optionally curated preset keys (e.g. `# to level of all attack skills`).
 */
export function knownModKeys(modData, presets = null) {
  const keys = new Set();
  for (const m of modData?.mods || []) {
    if ((m.domain === "item" || m.domain === "misc") && (m.kind === "prefix" || m.kind === "suffix")) {
      keys.add(ruleKey(m.text));
    }
  }
  for (const d of modData?.desecrated || []) {
    if (d?.text) keys.add(ruleKey(d.text));
  }
  if (presets) {
    for (const k of Object.keys(presets.global || {})) keys.add(ruleKey(k));
    for (const map of Object.values(presets.byClass || {})) {
      for (const k of Object.keys(map || {})) keys.add(ruleKey(k));
    }
  }
  return keys;
}

/**
 * Builds a `Map<ruleKey, { min, max, tiers }>` across all tiers of each equipment/jewel mod
 * in `src/data/mod-data.json` so rolled values can be normalized to `[0.25, 1.0]` quality weights.
 */
export function buildModRangeIndex(modData) {
  const index = new Map();
  for (const m of modData?.mods || []) {
    if ((m.domain !== "item" && m.domain !== "misc") || (m.kind !== "prefix" && m.kind !== "suffix")) continue;
    const key = ruleKey(m.text);
    const nums = extractNumbers(m.text);
    if (!nums.length) {
      if (!index.has(key)) index.set(key, { min: null, max: null, tiers: 1 });
      continue;
    }
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    const cur = index.get(key);
    if (!cur || cur.min == null) {
      index.set(key, { min: lo, max: hi, avgMin: avg, avgMax: avg, tiers: 1 });
    } else {
      cur.min = Math.min(cur.min, lo);
      cur.max = Math.max(cur.max, hi);
      cur.avgMin = Math.min(cur.avgMin, avg);
      cur.avgMax = Math.max(cur.avgMax, avg);
      cur.tiers += 1;
    }
  }
  return index;
}

/**
 * Computes a continuous roll-quality weight `q in [0.25, 1.0]` for a rolled mod line.
 * - Single-tier / binary mods return `1.0`.
 * - Multi-tier mods interpolate linearly between the stat's global min and max roll.
 */
export function computeModQuality(rawLine, key, rangeIndex) {
  const range = rangeIndex?.get(key);
  if (!range || range.min == null || range.max == null) return 1.0;
  if (range.max <= range.min) return 1.0;
  const nums = extractNumbers(rawLine);
  if (!nums.length) return 0.75;
  const val = nums.reduce((a, b) => a + b, 0) / nums.length;
  const lo = range.avgMin ?? range.min;
  const hi = range.avgMax ?? range.max;
  if (hi <= lo) return 1.0;
  const t = Math.max(0, Math.min(1, (val - lo) / (hi - lo)));
  return 0.25 + 0.75 * t;
}

/**
 * Parses all active GGG rate-limit policies from response headers (`x-rate-limit-rules` +
 * `x-rate-limit-<policy>` / `x-rate-limit-<policy>-state`), falling back to `ip` / `account` / `client`
 * when `x-rate-limit-rules` is omitted.
 */
export function parseRateLimitPolicies(headers) {
  if (!headers || typeof headers.get !== "function") return [];
  const rulesHeader = headers.get("x-rate-limit-rules");
  const policyNames = rulesHeader
    ? rulesHeader
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean)
    : ["ip", "account", "client"];

  const parsed = [];
  const seen = new Set();
  for (const policy of policyNames) {
    if (seen.has(policy)) continue;
    seen.add(policy);
    const rulesRaw = headers.get(`x-rate-limit-${policy}`);
    const stateRaw = headers.get(`x-rate-limit-${policy}-state`);
    if (!rulesRaw || !stateRaw) continue;

    const rules = rulesRaw.split(",").map((s) => s.trim().split(":").map(Number));
    const states = stateRaw.split(",").map((s) => s.trim().split(":").map(Number));
    if (!rules.length || rules.length !== states.length) continue;

    for (let i = 0; i < rules.length; i++) {
      const [maxHits, windowSec] = rules[i];
      const [curHits, , penaltySec] = states[i];
      if (!Number.isFinite(maxHits) || !Number.isFinite(windowSec) || maxHits <= 0 || windowSec <= 0) continue;
      parsed.push({
        policy,
        maxHits,
        windowSec,
        curHits: Number.isFinite(curHits) ? curHits : 0,
        penaltySec: Number.isFinite(penaltySec) ? penaltySec : 0,
      });
    }
  }
  return parsed;
}

/**
 * Parses GGG's rate-limit headers across all policies and returns a safe delay in milliseconds
 * before the next request to the same bucket.
 */
export function parseRateLimitDelay(headers, fallbackMs = 1500, minDelayMs = 350) {
  const policies = parseRateLimitPolicies(headers);
  if (!policies.length) return fallbackMs;

  let delayMs = minDelayMs;
  for (const { maxHits, windowSec, curHits, penaltySec } of policies) {
    if (penaltySec > 0) {
      delayMs = Math.max(delayMs, (penaltySec + 1) * 1000);
      continue;
    }

    const remaining = maxHits - curHits;
    const steadyPaceMs = Math.ceil((windowSec / maxHits) * 1000) + 200;
    if (remaining <= 1) {
      // One hit from tripping the bucket — back off conservatively.
      delayMs = Math.max(delayMs, Math.min(windowSec * 1000, steadyPaceMs * 2));
    } else if (remaining <= 2) {
      delayMs = Math.max(delayMs, Math.ceil(steadyPaceMs * 1.35));
    } else {
      // Respect the strictest window's steady pace without capping below it via fallbackMs.
      delayMs = Math.max(delayMs, steadyPaceMs);
    }
  }
  return Math.max(minDelayMs, delayMs);
}

/**
 * Sliding-window multi-policy rate limiter for GGG Trade2 buckets (`search`, `fetch`, `meta`).
 * Tracks exact request timestamps per bucket and syncs with server `curHits` to avoid tripping
 * long-window 429 penalties (e.g. `15:60:120` or `180:1800:600`) while maximizing throughput.
 */
export function createRateLimiter({ fallbackDelayMs = 2000, minDelayMs = 350, safetyMarginMs = 250 } = {}) {
  const buckets = new Map();

  function getBucket(name) {
    let b = buckets.get(name);
    if (!b) {
      b = { rules: new Map(), recentHits: [], blockedUntil: 0 };
      buckets.set(name, b);
    }
    return b;
  }

  function pruneArray(arr, cutoff) {
    let drop = 0;
    while (drop < arr.length && arr[drop] < cutoff) drop++;
    if (drop > 0) arr.splice(0, drop);
  }

  return {
    getWaitMs(name, now = Date.now()) {
      const b = getBucket(name);
      let waitMs = Math.max(0, b.blockedUntil - now);

      for (const rule of b.rules.values()) {
        pruneArray(rule.hits, now - rule.windowMs);
        // Reserve 1 slot when maxHits >= 3 so minor clock skew / shared IP drift won't trip a penalty.
        const effectiveMax = rule.maxHits >= 3 ? rule.maxHits - 1 : rule.maxHits;
        if (rule.hits.length >= effectiveMax) {
          const expireIdx = rule.hits.length - effectiveMax;
          const unlockAt = rule.hits[expireIdx] + rule.windowMs + safetyMarginMs;
          waitMs = Math.max(waitMs, unlockAt - now);
        }
      }
      return Math.max(0, Math.ceil(waitMs));
    },

    recordRequest(name, now = Date.now()) {
      const b = getBucket(name);
      b.recentHits.push(now);
      if (b.recentHits.length > 256) b.recentHits.splice(0, b.recentHits.length - 256);
      for (const rule of b.rules.values()) {
        rule.hits.push(now);
        pruneArray(rule.hits, now - rule.windowMs - safetyMarginMs);
      }
      b.blockedUntil = Math.max(b.blockedUntil, now + minDelayMs);
    },

    learnFromHeaders(name, headers, now = Date.now(), { is429 = false, fallbackMs, retryAttempt = 0 } = {}) {
      const b = getBucket(name);
      const policies = parseRateLimitPolicies(headers);

      if (is429) {
        const retryHeader = headers && typeof headers.get === "function" ? Number(headers.get("retry-after")) : NaN;
        const maxPenalty = policies.reduce((m, p) => Math.max(m, p.penaltySec), 0);
        const backoffSec =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? retryHeader + 2
            : maxPenalty > 0
              ? maxPenalty + 2
              : Math.min(120, 15 * 2 ** Math.min(retryAttempt, 3));
        b.blockedUntil = Math.max(b.blockedUntil, now + backoffSec * 1000);
        return backoffSec * 1000;
      }

      if (!policies.length) {
        const delay = fallbackMs ?? fallbackDelayMs;
        b.blockedUntil = Math.max(b.blockedUntil, now + delay);
        return delay;
      }

      const activeKeys = new Set();
      for (const { policy, maxHits, windowSec, curHits, penaltySec } of policies) {
        const key = `${policy}:${maxHits}:${windowSec}`;
        activeKeys.add(key);
        const windowMs = windowSec * 1000;
        if (penaltySec > 0) {
          b.blockedUntil = Math.max(b.blockedUntil, now + (penaltySec + 1) * 1000);
        }
        let rule = b.rules.get(key);
        if (!rule) {
          rule = {
            maxHits,
            windowMs,
            hits: b.recentHits.filter((t) => t >= now - windowMs),
          };
          b.rules.set(key, rule);
        }
        pruneArray(rule.hits, now - windowMs);
        if (curHits > rule.hits.length) {
          const missing = curHits - rule.hits.length;
          // External hits on a shared IP occurred earlier in the window; spacing them across
          // the first half of the window avoids stalling for the full windowMs unnecessarily.
          const spanMs = Math.floor(windowMs * 0.5);
          for (let i = 0; i < missing; i++) {
            const frac = missing === 1 ? 0.5 : i / (missing - 1);
            rule.hits.push(now - spanMs + Math.round(frac * spanMs));
          }
          rule.hits.sort((a, b) => a - b);
        }
      }
      for (const key of b.rules.keys()) {
        if (!activeKeys.has(key)) b.rules.delete(key);
      }
      return this.getWaitMs(name, now);
    },
  };
}

/** Normalizes a Trade2 `{ amount, currency }` listing price into Exalt-equivalent units. */
export function normalizePriceEx(price, rates = DEFAULT_CURRENCY_RATES) {
  if (!price || typeof price.amount !== "number" || !Number.isFinite(price.amount) || price.amount <= 0) {
    return null;
  }
  const cur = String(price.currency || "").toLowerCase().trim();
  const mult = rates[cur];
  if (!mult || !Number.isFinite(mult)) return null;
  return price.amount * mult;
}

/** Counts extra augmentable sockets beyond the item class's normal socket count. */
export function countExtraSockets(item, itemClass) {
  const total = Array.isArray(item?.sockets) ? item.sockets.length : 0;
  if (ZERO_SOCKET_CLASSES.has(itemClass)) return 0;
  const normal = TWO_SOCKET_CLASSES.has(itemClass) ? 2 : 1;
  return Math.max(0, total - normal);
}

/** Extracts a compact, privacy-minimal snapshot entry from a Trade2 `fetch` result entry. */
export function extractSnapshotEntry(rawEntry, itemClass, band, rates = DEFAULT_CURRENCY_RATES) {
  const item = rawEntry?.item;
  if (!item) return null;
  const listing = rawEntry?.listing || {};
  const price = listing.price || null;
  const mods = [
    ...(item.explicitMods || []),
    ...(item.fracturedMods || []),
    ...(item.desecratedMods || []),
  ]
    .map(modLineText)
    .filter(Boolean);
  return {
    id: rawEntry.id || item.id || "",
    band,
    account: listing.account?.name || "",
    indexed: listing.indexed || null,
    priceAmount: typeof price?.amount === "number" ? price.amount : null,
    priceCurrency: price?.currency || null,
    priceEx: normalizePriceEx(price, rates),
    ilvl: typeof item.ilvl === "number" ? item.ilvl : 0,
    baseType: item.baseType || item.typeLine || "",
    extraSockets: countExtraSockets(item, itemClass),
    mods,
  };
}

/** Exponential staleness decay weight based on `listing.indexed` age in days. */
export function ageWeight(indexedIso, nowMs = Date.now(), halfLifeDays = 4) {
  if (!indexedIso) return 0.7;
  const ts = Date.parse(indexedIso);
  if (!Number.isFinite(ts)) return 0.7;
  const ageDays = Math.max(0, (nowMs - ts) / 86_400_000);
  return Math.max(0.1, Math.min(1.0, Math.pow(0.5, ageDays / halfLifeDays)));
}

/**
 * Deduplicates repeat sellers & identical mod-fingerprints within a slot's listings.
 * Keeps the newest listings first and caps each account to `maxPerAccount` entries per band.
 */
export function deduplicateListings(entries, { maxPerAccount = 2 } = {}) {
  const sorted = [...entries].sort((a, b) => {
    const ta = a.indexed ? Date.parse(a.indexed) || 0 : 0;
    const tb = b.indexed ? Date.parse(b.indexed) || 0 : 0;
    return tb - ta;
  });

  const accountCounts = new Map();
  const seenFingerprints = new Set();
  const out = [];

  for (const e of sorted) {
    const modSig = (e.mods || [])
      .map((m) => ruleKey(modLineText(m)))
      .filter(Boolean)
      .sort()
      .join("|");
    const fp = `${e.band || ""}:${e.account || ""}:${modSig}`;
    if (modSig && seenFingerprints.has(fp)) continue;

    if (e.account) {
      const acctKey = `${e.band || ""}:${e.account}`;
      const count = accountCounts.get(acctKey) || 0;
      if (count >= maxPerAccount) continue;
      accountCounts.set(acctKey, count + 1);
    }

    if (modSig) seenFingerprints.add(fp);
    out.push(e);
  }
  return out;
}

/** Extracts deduplicated `{ key, quality }` pairs for known mods on a single snapshot entry. */
function extractKnownModQualities(entry, knownKeys, rangeIndex) {
  const best = new Map();
  for (const rawMod of entry.mods || []) {
    const rawLine = modLineText(rawMod);
    if (!rawLine) continue;
    const k = ruleKey(rawLine);
    if (!knownKeys.has(k)) continue;
    const q = computeModQuality(rawLine, k, rangeIndex);
    const prev = best.get(k);
    if (prev == null || q > prev) best.set(k, q);
  }
  return best;
}

// --- Algorithm 1: Legacy Baseline (`rankFromSignal`) ---

export function rankFromSignal(highFreq, midFreq) {
  const lift = (highFreq + 0.05) / (midFreq + 0.05);
  if (highFreq >= 0.4 && lift >= 2.2) return "S+";
  if (highFreq >= 0.3 && lift >= 1.7) return "S";
  if (highFreq >= 0.2 && lift >= 1.25) return "A";
  if (highFreq >= 0.14) return "B";
  return null;
}

export function scoreBaseline(entries, knownKeys) {
  const high = entries.filter((e) => e.band === "high");
  const mid = entries.filter((e) => e.band === "mid");
  const results = new Map();
  if (!high.length || !mid.length) return results;

  const countBinary = (list) => {
    const counts = new Map();
    for (const e of list) {
      const seen = new Set();
      for (const rawMod of e.mods || []) {
        const line = modLineText(rawMod);
        if (!line) continue;
        const k = ruleKey(line);
        if (knownKeys.has(k) && !seen.has(k)) {
          seen.add(k);
          counts.set(k, (counts.get(k) || 0) + 1);
        }
      }
    }
    return counts;
  };

  const hc = countBinary(high);
  const mc = countBinary(mid);
  for (const [k, count] of hc.entries()) {
    const hf = count / high.length;
    const mf = (mc.get(k) || 0) / mid.length;
    const lift = (hf + 0.05) / (mf + 0.05);
    const rank = rankFromSignal(hf, mf);
    results.set(k, { score: lift, rank, count, highFreq: hf, midFreq: mf });
  }
  return results;
}

// --- Algorithm 2: Weighted Empirical Bayes Log-Odds ---

export function rankFromEmpiricalBayes(score, weightedHighFreq, support) {
  if (support < 3 || score <= 0.2) return null;
  if (score >= 1.15 && weightedHighFreq >= 0.18 && support >= 5) return "S+";
  if (score >= 0.75 && weightedHighFreq >= 0.12 && support >= 4) return "S";
  if (score >= 0.42 && weightedHighFreq >= 0.08 && support >= 3) return "A";
  if (score >= 0.2 && weightedHighFreq >= 0.06 && support >= 3) return "B";
  return null;
}

export function scoreEmpiricalBayes(entries, knownKeys, rangeIndex, opts = {}) {
  const {
    nowMs = Date.now(),
    halfLifeDays = 4,
    maxPerAccount = 2,
    priorAlpha = 4.0,
    seZ = 0.5,
  } = opts;

  const clean = deduplicateListings(entries, { maxPerAccount });
  const high = clean.filter((e) => e.band === "high");
  const mid = clean.filter((e) => e.band === "mid");
  const results = new Map();
  if (high.length < 4 || mid.length < 4) return results;

  let wHighTotal = 0;
  let wMidTotal = 0;
  const wHigh = new Map();
  const wMid = new Map();
  const rawHigh = new Map();

  for (const e of high) {
    const w = ageWeight(e.indexed, nowMs, halfLifeDays);
    wHighTotal += w;
    for (const [k, q] of extractKnownModQualities(e, knownKeys, rangeIndex)) {
      wHigh.set(k, (wHigh.get(k) || 0) + w * q);
      rawHigh.set(k, (rawHigh.get(k) || 0) + 1);
    }
  }
  for (const e of mid) {
    const w = ageWeight(e.indexed, nowMs, halfLifeDays);
    wMidTotal += w;
    for (const [k, q] of extractKnownModQualities(e, knownKeys, rangeIndex)) {
      wMid.set(k, (wMid.get(k) || 0) + w * q);
    }
  }

  const allKeys = new Set([...wHigh.keys(), ...wMid.keys()]);
  for (const k of allKeys) {
    const ch = wHigh.get(k) || 0;
    const cm = wMid.get(k) || 0;
    const support = rawHigh.get(k) || 0;
    const p0 = (ch + cm + 0.5) / (wHighTotal + wMidTotal + 1);
    const pH = Math.max(1e-4, Math.min(1 - 1e-4, (ch + priorAlpha * p0) / (wHighTotal + priorAlpha)));
    const pM = Math.max(1e-4, Math.min(1 - 1e-4, (cm + priorAlpha * p0) / (wMidTotal + priorAlpha)));
    const logOdds = Math.log((pH / (1 - pH)) / (pM / (1 - pM)));
    const se = Math.sqrt(1 / (ch + priorAlpha) + 1 / (cm + priorAlpha));
    const conservative = logOdds - seZ * se;
    const weightedHighFreq = ch / Math.max(1e-6, wHighTotal);
    const rank = rankFromEmpiricalBayes(conservative, weightedHighFreq, support);
    results.set(k, { score: conservative, logOdds, rank, count: support, highFreq: weightedHighFreq });
  }
  return results;
}

// --- Algorithm 3: Weighted L2-Regularized Ridge Regression on log(priceEx) ---

/** Solves `A * x = b` for a small dense square matrix `A` using Gaussian elimination with partial pivoting. */
export function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) continue;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    if (Math.abs(M[i][i]) < 1e-12) {
      x[i] = 0;
      continue;
    }
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = sum / M[i][i];
  }
  return x;
}

function winsorize(values, lowQ = 0.02, highQ = 0.98) {
  if (values.length < 5) return [...values];
  const sorted = [...values].sort((a, b) => a - b);
  const lo = sorted[Math.floor(lowQ * (sorted.length - 1))];
  const hi = sorted[Math.ceil(highQ * (sorted.length - 1))];
  return values.map((v) => Math.max(lo, Math.min(hi, v)));
}

export function rankFromRidgeBeta(beta, support) {
  if (support < 3 || beta <= 0.12) return null;
  if (beta >= 0.7 && support >= 5) return "S+";
  if (beta >= 0.42 && support >= 4) return "S";
  if (beta >= 0.24 && support >= 3) return "A";
  if (beta >= 0.12 && support >= 3) return "B";
  return null;
}

export function scoreRidgeLogPrice(entries, knownKeys, rangeIndex, opts = {}) {
  const {
    nowMs = Date.now(),
    halfLifeDays = 4,
    maxPerAccount = 2,
    lambda = 8.0,
    controlLambda = 1.0,
    minSupport = 3,
  } = opts;

  const clean = deduplicateListings(entries, { maxPerAccount }).filter(
    (e) => typeof e.priceEx === "number" && Number.isFinite(e.priceEx) && e.priceEx > 0,
  );
  const results = new Map();
  if (clean.length < 10) return results;

  // Count support per mod across priced listings.
  const modSupport = new Map();
  const parsedMods = clean.map((e) => {
    const qMap = extractKnownModQualities(e, knownKeys, rangeIndex);
    for (const k of qMap.keys()) {
      modSupport.set(k, (modSupport.get(k) || 0) + 1);
    }
    return qMap;
  });

  const activeMods = [...modSupport.entries()]
    .filter(([, c]) => c >= minSupport)
    .map(([k]) => k)
    .sort();
  if (!activeMods.length) return results;

  const modIndex = new Map(activeMods.map((k, idx) => [k, idx]));

  // Standardize ilvl control covariate so its penalty scale matches binary/quality features.
  const ilvls = clean.map((e) => e.ilvl || 0);
  const meanIlvl = ilvls.reduce((a, b) => a + b, 0) / ilvls.length;
  const stdIlvl = Math.sqrt(ilvls.reduce((s, v) => s + (v - meanIlvl) ** 2, 0) / ilvls.length) || 1;

  const rawY = clean.map((e) => Math.log(e.priceEx));
  const y = winsorize(rawY, 0.02, 0.98);
  const weights = clean.map((e) => ageWeight(e.indexed, nowMs, halfLifeDays));

  // Columns: [0: intercept, 1: ilvl_z, 2: extraSockets, 3..3+M-1: activeMods]
  const p = 3 + activeMods.length;
  const XtWX = Array.from({ length: p }, () => new Array(p).fill(0));
  const XtWy = new Array(p).fill(0);

  for (let i = 0; i < clean.length; i++) {
    const w = weights[i];
    const row = [
      [0, 1],
      [1, (ilvls[i] - meanIlvl) / stdIlvl],
      [2, clean[i].extraSockets || 0],
    ];
    for (const [k, q] of parsedMods[i].entries()) {
      const idx = modIndex.get(k);
      if (idx != null) row.push([3 + idx, q]);
    }

    for (let a = 0; a < row.length; a++) {
      const [ca, va] = row[a];
      const wva = w * va;
      XtWy[ca] += wva * y[i];
      for (let b = a; b < row.length; b++) {
        const [cb, vb] = row[b];
        const prod = wva * vb;
        XtWX[ca][cb] += prod;
        if (cb !== ca) XtWX[cb][ca] += prod;
      }
    }
  }

  // L2 ridge penalties (never penalize intercept).
  XtWX[1][1] += controlLambda;
  XtWX[2][2] += controlLambda;
  for (let j = 0; j < activeMods.length; j++) {
    XtWX[3 + j][3 + j] += lambda;
  }

  const beta = solveLinearSystem(XtWX, XtWy);
  for (let j = 0; j < activeMods.length; j++) {
    const k = activeMods[j];
    const coef = beta[3 + j];
    const support = modSupport.get(k) || 0;
    const rank = rankFromRidgeBeta(coef, support);
    results.set(k, { score: coef, beta: coef, rank, count: support });
  }
  return results;
}

/**
 * Aggregates per-slot Ridge results into slot-normalized `global` rankings.
 * Only considers mods observed in at least `minSlots` item classes so slot-exclusive mods
 * stay cleanly scoped to `byClass` while cross-slot price drivers promote into `global`.
 */
export function computeGlobalRidgeRanks(perSlotResults, { minSlots = 2 } = {}) {
  const buckets = new Map();
  for (const slotMap of Object.values(perSlotResults || {})) {
    if (!slotMap) continue;
    for (const [k, info] of slotMap.entries()) {
      if (!Number.isFinite(info?.score) || !info?.count) continue;
      if (!buckets.has(k)) buckets.set(k, { wSum: 0, wBeta: 0, totalSupport: 0, slots: 0 });
      const b = buckets.get(k);
      const w = Math.sqrt(info.count);
      b.wSum += w;
      b.wBeta += w * info.score;
      b.totalSupport += info.count;
      b.slots += 1;
    }
  }

  const globalResults = new Map();
  for (const [k, b] of buckets.entries()) {
    if (b.slots < minSlots || b.wSum <= 0) continue;
    const avgBeta = b.wBeta / b.wSum;
    const rank = rankFromRidgeBeta(avgBeta, b.totalSupport);
    globalResults.set(k, { score: avgBeta, beta: avgBeta, rank, count: b.totalSupport, slots: b.slots });
  }
  return globalResults;
}

// --- Offline Evaluation & Leakage-Free Splitting ---

/** Deterministic Mulberry32 PRNG for reproducible benchmark splits. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seller-grouped stratified train/test split so the same account never appears in both halves.
 * Entries without an account name are treated as singleton groups.
 */
export function splitBySeller(entries, { trainRatio = 0.6, seed = 42 } = {}) {
  const rng = mulberry32(seed);
  const groups = new Map();
  let anonIdx = 0;

  for (const e of entries) {
    const key = e.account ? `acct:${e.account}` : `anon:${anonIdx++}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }

  // Stratify groups by their majority band ("high" vs "mid").
  const buckets = { high: [], mid: [], other: [] };
  for (const group of groups.values()) {
    const highCount = group.filter((e) => e.band === "high").length;
    const midCount = group.filter((e) => e.band === "mid").length;
    const b = highCount > midCount ? "high" : midCount > 0 ? "mid" : "other";
    buckets[b].push(group);
  }

  const train = [];
  const test = [];
  for (const list of Object.values(buckets)) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const targetTrain = Math.round(list.reduce((s, g) => s + g.length, 0) * trainRatio);
    let curTrain = 0;
    for (const g of list) {
      if (curTrain < targetTrain) {
        train.push(...g);
        curTrain += g.length;
      } else {
        test.push(...g);
      }
    }
  }
  return { train, test };
}

function averageRanks(values) {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avg;
    i = j + 1;
  }
  return ranks;
}

/** Computes Spearman rank correlation coefficient in `[-1, 1]`, or `null` if degenerate. */
export function spearmanCorrelation(xs, ys) {
  if (!xs.length || xs.length !== ys.length || xs.length < 3) return null;
  const rx = averageRanks(xs);
  const ry = averageRanks(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / rx.length;
  const my = ry.reduce((a, b) => a + b, 0) / ry.length;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const a = rx[i] - mx;
    const b = ry[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  return num / Math.sqrt(dx * dy);
}

/** Computes ROC-AUC for separating binary labels (`1` = high, `0` = mid) by continuous `scores`. */
export function rocAuc(labels, scores) {
  let pos = 0;
  let neg = 0;
  let wins = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === 1) pos++;
    else neg++;
  }
  if (pos === 0 || neg === 0) return null;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== 1) continue;
    for (let j = 0; j < labels.length; j++) {
      if (labels[j] !== 0) continue;
      if (scores[i] > scores[j]) wins += 1;
      else if (scores[i] === scores[j]) wins += 0.5;
    }
  }
  return wins / (pos * neg);
}

/**
 * Scores a held-out item using DabloonPoe's discrete rank weights (`S+=200, S=150, A=100, B=60`)
 * multiplied by each mod's roll quality, mirroring in-app item evaluation.
 */
export function scoreItemWithRanks(entry, rankResults, knownKeys, rangeIndex) {
  let total = 0;
  for (const [k, q] of extractKnownModQualities(entry, knownKeys, rangeIndex)) {
    const r = rankResults.get(k);
    if (r?.rank && RANK_SCORE[r.rank]) {
      total += RANK_SCORE[r.rank] * q;
    }
  }
  return total;
}

/** Evaluates a scoring function on a train/test split for a single item class. */
export function evaluateAlgorithm(trainEntries, testEntries, scorerFn, knownKeys, rangeIndex) {
  const fitted = scorerFn(trainEntries, knownKeys, rangeIndex);
  const pricedTest = testEntries.filter((e) => typeof e.priceEx === "number" && e.priceEx > 0);
  const predScores = pricedTest.map((e) => scoreItemWithRanks(e, fitted, knownKeys, rangeIndex));
  const logPrices = pricedTest.map((e) => Math.log(e.priceEx));

  const bandTest = testEntries.filter((e) => e.band === "high" || e.band === "mid");
  const bandLabels = bandTest.map((e) => (e.band === "high" ? 1 : 0));
  const bandScores = bandTest.map((e) => scoreItemWithRanks(e, fitted, knownKeys, rangeIndex));

  const promoted = [...fitted.entries()]
    .filter(([, v]) => v.rank != null)
    .sort((a, b) => (RANK_ORDER[b[1].rank] - RANK_ORDER[a[1].rank]) || (b[1].score - a[1].score));

  return {
    spearman: spearmanCorrelation(predScores, logPrices),
    auc: rocAuc(bandLabels, bandScores),
    promotedCount: promoted.length,
    topMods: promoted.slice(0, 10).map(([key, v]) => ({ key, rank: v.rank, score: v.score, count: v.count })),
  };
}

/**
 * Measures split-half rank stability across `rounds` random seller-disjoint 50/50 splits.
 * Higher correlation means the scoring method is less sensitive to sampling noise.
 */
export function bootstrapStability(entries, scorerFn, knownKeys, rangeIndex, { rounds = 10, seed = 101 } = {}) {
  const corrs = [];
  for (let r = 0; r < rounds; r++) {
    const { train: halfA, test: halfB } = splitBySeller(entries, { trainRatio: 0.5, seed: seed + r * 31 });
    if (halfA.length < 10 || halfB.length < 10) continue;
    const resA = scorerFn(halfA, knownKeys, rangeIndex);
    const resB = scorerFn(halfB, knownKeys, rangeIndex);
    const shared = [...resA.keys()].filter((k) => resB.has(k));
    if (shared.length < 3) continue;
    const sA = shared.map((k) => resA.get(k).score);
    const sB = shared.map((k) => resB.get(k).score);
    const rho = spearmanCorrelation(sA, sB);
    if (rho != null) corrs.push(rho);
  }
  if (!corrs.length) return null;
  return corrs.reduce((a, b) => a + b, 0) / corrs.length;
}

const SYNERGY_SKIP_FILLER = new Set([
  "# to maximum life",
  "#% to fire resistance",
  "#% to cold resistance",
  "#% to lightning resistance",
  "#% to chaos resistance",
  "#% to all elemental resistances",
  "#% increased rarity of items found",
  "# to strength",
  "# to dexterity",
  "# to intelligence",
  "# to all attributes",
]);

/**
 * Discovers slot-level co-occurring mod synergy pairs directly from the Trade2 high-value band.
 * Keeps pairs that appear together frequently on expensive rares with positive statistical lift
 * over independence, excluding universal filler stats (resistances, flat life, attributes, rarity).
 */
export function discoverTradeSynergyPairs(
  snapshotCategories,
  knownKeys,
  { minHighItems = 12, minCoCount = 5, minCoRate = 0.15, minLift = 1.25, maxPerSlot = 4 } = {},
) {
  const result = {};
  for (const [itemClass, entries] of Object.entries(snapshotCategories || {})) {
    const highEntries = deduplicateListings(
      (entries || []).filter((e) => e.band === "high"),
      { maxPerAccount: 2 },
    );
    const n = highEntries.length;
    if (n < minHighItems) continue;

    const singleCounts = new Map();
    const pairCounts = new Map();

    for (const entry of highEntries) {
      const modKeys = new Set();
      for (const rawLine of entry.mods || []) {
        const k = ruleKey(modLineText(rawLine));
        if (!k || SYNERGY_SKIP_FILLER.has(k)) continue;
        if (knownKeys && !knownKeys.has(k)) continue;
        modKeys.add(k);
      }
      const sorted = [...modKeys].sort();
      for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        singleCounts.set(a, (singleCounts.get(a) || 0) + 1);
        for (let j = i + 1; j < sorted.length; j++) {
          const b = sorted[j];
          const pairKey = `${a}\0${b}`;
          pairCounts.set(pairKey, (pairCounts.get(pairKey) || 0) + 1);
        }
      }
    }

    const candidates = [];
    for (const [pairKey, count] of pairCounts.entries()) {
      if (count < minCoCount) continue;
      const coRate = count / n;
      if (coRate < minCoRate) continue;
      const [a, b] = pairKey.split("\0");
      const pA = (singleCounts.get(a) || 1) / n;
      const pB = (singleCounts.get(b) || 1) / n;
      const lift = coRate / (pA * pB);
      if (lift < minLift) continue;
      candidates.push({ pair: [a, b], score: coRate * Math.log2(1 + lift) });
    }

    candidates.sort((x, y) => y.score - x.score);
    if (candidates.length) {
      result[itemClass] = candidates.slice(0, maxPerSlot).map((c) => c.pair);
    }
  }
  return result;
}

