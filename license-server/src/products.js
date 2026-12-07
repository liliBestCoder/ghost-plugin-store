// Mianbaoduo (mbd.pub) product urlkey -> Ghost plugin & tier catalog.
//
// Each Mianbaoduo tier has a distinct work `urlkey` (the path segment in
// https://mbd.pub/o/bread/<urlkey>). Extra or overridden entries can be
// supplied at runtime via `env.PRODUCT_MAP_JSON` without redeploying code.

export const DEFAULT_PRODUCTS = {
  // ---- PAT All in One (com.ghostproxifier.pat-all-in-one) ----
  "YZaXk5ZpZw==": {
    pluginId: "com.ghostproxifier.pat-all-in-one",
    pluginName: "PAT All in One",
    tier: "month",
    tierLabel: "月度版（30 天）",
    minDays: 30,
    minAmount: 9.9
  },
  "YZaXk5Zpaw==": {
    pluginId: "com.ghostproxifier.pat-all-in-one",
    pluginName: "PAT All in One",
    tier: "quarter",
    tierLabel: "季度版（90 天）",
    minDays: 90,
    minAmount: 22.9
  },
  "YZaXk5ZpbA==": {
    pluginId: "com.ghostproxifier.pat-all-in-one",
    pluginName: "PAT All in One",
    tier: "year",
    tierLabel: "年度版（365 天）",
    minDays: 365,
    minAmount: 99.9
  },

  // ---- Snagbox / 茄盒 (com.ghostproxifier.snagbox) ----
  "YZaWkp1xZw==": {
    pluginId: "com.ghostproxifier.snagbox",
    pluginName: "茄盒（Snagbox）",
    tier: "month",
    tierLabel: "月度版（30 天）",
    minDays: 30,
    minAmount: 19.9
  },
  "YZaWkp9paQ==": {
    pluginId: "com.ghostproxifier.snagbox",
    pluginName: "茄盒（Snagbox）",
    tier: "quarter",
    tierLabel: "季度版（90 天）",
    minDays: 90,
    minAmount: 59.9
  },
  "YZaWkp9paw==": {
    pluginId: "com.ghostproxifier.snagbox",
    pluginName: "茄盒（Snagbox）",
    tier: "year",
    tierLabel: "年度版（365 天）",
    minDays: 365,
    minAmount: 179.9
  }
};

export const TIER_DEFAULTS = {
  month: { tierLabel: "月度版（30 天）", minDays: 30 },
  quarter: { tierLabel: "季度版（90 天）", minDays: 90 },
  year: { tierLabel: "年度版（365 天）", minDays: 365 }
};

export function normalizeUrlKey(raw) {
  if (typeof raw !== "string") return "";
  let s = raw.trim();
  if (!s) return "";
  try {
    if (s.includes("%")) s = decodeURIComponent(s);
  } catch {
    // Keep original trimmed string if malformed percent-encoding.
  }
  return s;
}

export function getProductCatalog(env) {
  const merged = { ...DEFAULT_PRODUCTS };
  if (env && typeof env.PRODUCT_MAP_JSON === "string" && env.PRODUCT_MAP_JSON.trim()) {
    try {
      const extra = JSON.parse(env.PRODUCT_MAP_JSON);
      if (extra && typeof extra === "object" && !Array.isArray(extra)) {
        for (const [k, v] of Object.entries(extra)) {
          if (v && typeof v === "object" && v.pluginId && v.tier) {
            const defaults = TIER_DEFAULTS[v.tier] || { tierLabel: v.tier, minDays: 30 };
            merged[normalizeUrlKey(k)] = {
              pluginId: String(v.pluginId),
              pluginName: String(v.pluginName || v.pluginId),
              tier: String(v.tier),
              tierLabel: String(v.tierLabel || defaults.tierLabel),
              minDays: Number(v.minDays || defaults.minDays),
              minAmount: Number(v.minAmount || 0)
            };
          }
        }
      }
    } catch {
      // Ignore invalid override JSON and fall back to defaults.
    }
  }
  return merged;
}

export function resolveProduct(urlKey, env) {
  const key = normalizeUrlKey(urlKey);
  if (!key) return null;
  const catalog = getProductCatalog(env);
  return catalog[key] || null;
}

export function findProductMeta(pluginId, tier, env) {
  const catalog = getProductCatalog(env);
  for (const item of Object.values(catalog)) {
    if (item.pluginId === pluginId && item.tier === tier) return item;
  }
  const defaults = TIER_DEFAULTS[tier] || { tierLabel: tier, minDays: 30 };
  return {
    pluginId,
    pluginName: pluginId,
    tier,
    tierLabel: defaults.tierLabel,
    minDays: defaults.minDays,
    minAmount: 0
  };
}
