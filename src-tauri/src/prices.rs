//! Prices from poe.ninja's public PoE2 API (economy overviews) and GGG's public hourly Currency
//! Exchange digest. Fetched here and not in the webview (no CORS). Read-only, cached hourly.

use std::collections::HashMap;
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri_plugin_http::reqwest;

const API: &str = "https://poe.ninja/poe2/api";
const EXCHANGE_API: &str = "https://web.poecdn.com/api/currency-exchange/poe2";
/// Official GGG metadata IDs for the three reference currencies: [Exalted, Chaos, Divine].
const EXCHANGE_UNITS: [&str; 3] = [
    "Metadata/Items/Currency/CurrencyAddModToRare",
    "Metadata/Items/Currency/CurrencyRerollRare",
    "Metadata/Items/Currency/CurrencyModValues",
];
/// Exchange overviews: every stackable category of poe.ninja's PoE2 economy (must match prices.rs).
const CATEGORIES: [&str; 15] = ["Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores", "Idols", "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks"];
/// Stash item overviews: unique equipment/jewel/relic/tablet categories on poe.ninja's PoE2 economy.
const UNIQUE_CATEGORIES: [&str; 8] = ["UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels", "UniqueSanctumRelics", "UniqueTablets"];

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn client() -> Result<reqwest::Client, String> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("DabloonPoe/", env!("CARGO_PKG_VERSION"), " (contact: https://github.com/WhisCatz/DabloonPoe)"))
                .timeout(std::time::Duration::from_secs(20))
                .build()
                .map_err(|e| e.to_string())
        })
        .clone()
}

async fn get(url: reqwest::Url) -> Result<Value, String> {
    let response = client()?.get(url).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("poe.ninja answered {}", response.status()));
    }
    let body = response.bytes().await.map_err(|e| e.to_string())?;
    serde_json::from_slice(&body).map_err(|e| e.to_string())
}

/// Compact hourly GGG Currency Exchange rates, volumes & resting stocks for one league:
/// `rates[metadata_id]` = `[exalted_per_unit, chaos_per_unit, divine_per_unit]` (`0.0` when absent).
/// `volumes[metadata_id]` = `[items_traded_vs_exalted, items_traded_vs_chaos, items_traded_vs_divine]`.
/// `unit_volumes[metadata_id]` = `[exalted_traded, chaos_traded, divine_traded]` on each pair.
/// `unit_stocks[metadata_id]` = resting currency stock observed on each pair (0 = no stock).
/// `item_stocks[metadata_id]` = resting item stock observed on each pair (0 = no stock).
/// `low_rates[metadata_id]` = lowest observed unit-per-item ratio during the hour (`0.0` when absent).
/// `high_rates[metadata_id]` = highest observed unit-per-item ratio during the hour (`0.0` when absent).
#[derive(Debug, Clone, Serialize)]
pub struct ExchangeDigest {
    pub league: String,
    pub hour: u64,
    pub rates: HashMap<String, [f64; 3]>,
    pub volumes: HashMap<String, [u64; 3]>,
    pub unit_volumes: HashMap<String, [u64; 3]>,
    pub unit_stocks: HashMap<String, [u64; 3]>,
    pub item_stocks: HashMap<String, [u64; 3]>,
    pub low_rates: HashMap<String, [f64; 3]>,
    pub high_rates: HashMap<String, [f64; 3]>,
}

#[derive(Deserialize)]
struct RawExchangeDigest {
    #[serde(default)]
    next_change_id: u64,
    #[serde(default)]
    markets: Vec<RawExchangeMarket>,
}

#[derive(Deserialize)]
struct RawExchangeMarket {
    #[serde(default)]
    league: String,
    #[serde(default)]
    market_pair: Vec<String>,
    #[serde(default)]
    volume_traded: HashMap<String, u64>,
    #[serde(default)]
    lowest_stock: HashMap<String, u64>,
    #[serde(default)]
    highest_stock: HashMap<String, u64>,
    #[serde(default)]
    lowest_ratio: HashMap<String, u64>,
    #[serde(default)]
    highest_ratio: HashMap<String, u64>,
}

fn ratio_bounds(
    lowest_ratio: &HashMap<String, u64>,
    highest_ratio: &HashMap<String, u64>,
    item_id: &str,
    unit_id: &str,
) -> (f64, f64) {
    let mut vals = [0.0_f64; 2];
    let mut count = 0usize;
    for map in [lowest_ratio, highest_ratio] {
        let item_n = map.get(item_id).copied().unwrap_or(0);
        let unit_n = map.get(unit_id).copied().unwrap_or(0);
        if item_n > 0 && unit_n > 0 {
            vals[count] = unit_n as f64 / item_n as f64;
            count += 1;
        }
    }
    match count {
        0 => (0.0, 0.0),
        1 => (vals[0], vals[0]),
        _ => (vals[0].min(vals[1]), vals[0].max(vals[1])),
    }
}

fn parse_exchange_digest(league: &str, hour: u64, body: &[u8]) -> Result<ExchangeDigest, String> {
    let raw: RawExchangeDigest = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if raw.next_change_id != hour.saturating_add(3600) || raw.markets.is_empty() {
        return Err("exchange hour unavailable".to_string());
    }
    let mut rates: HashMap<String, [f64; 3]> = HashMap::new();
    let mut volumes: HashMap<String, [u64; 3]> = HashMap::new();
    let mut unit_volumes: HashMap<String, [u64; 3]> = HashMap::new();
    let mut unit_stocks: HashMap<String, [u64; 3]> = HashMap::new();
    let mut item_stocks: HashMap<String, [u64; 3]> = HashMap::new();
    let mut low_rates: HashMap<String, [f64; 3]> = HashMap::new();
    let mut high_rates: HashMap<String, [f64; 3]> = HashMap::new();
    for market in raw.markets {
        if market.market_pair.len() != 2 || !market.league.eq_ignore_ascii_case(league) {
            continue;
        }
        let a = &market.market_pair[0];
        let b = &market.market_pair[1];
        let va = market.volume_traded.get(a).copied().unwrap_or(0);
        let vb = market.volume_traded.get(b).copied().unwrap_or(0);
        if va == 0 || vb == 0 {
            continue;
        }
        let sa = market
            .lowest_stock
            .get(a)
            .copied()
            .unwrap_or(0)
            .max(market.highest_stock.get(a).copied().unwrap_or(0));
        let sb = market
            .lowest_stock
            .get(b)
            .copied()
            .unwrap_or(0)
            .max(market.highest_stock.get(b).copied().unwrap_or(0));
        for (item_id, unit_id, item_vol, unit_vol, item_stock, unit_stock) in
            [(a, b, va, vb, sa, sb), (b, a, vb, va, sb, sa)]
        {
            if let Some(idx) = EXCHANGE_UNITS.iter().position(|u| *u == unit_id) {
                let entry = rates.entry(item_id.clone()).or_insert([0.0; 3]);
                entry[idx] = unit_vol as f64 / item_vol as f64;
                let vol_entry = volumes.entry(item_id.clone()).or_insert([0; 3]);
                vol_entry[idx] = item_vol;
                let uvol_entry = unit_volumes.entry(item_id.clone()).or_insert([0; 3]);
                uvol_entry[idx] = unit_vol;
                let ustock_entry = unit_stocks.entry(item_id.clone()).or_insert([0; 3]);
                ustock_entry[idx] = unit_stock;
                let istock_entry = item_stocks.entry(item_id.clone()).or_insert([0; 3]);
                istock_entry[idx] = item_stock;
                let (lo, hi) = ratio_bounds(&market.lowest_ratio, &market.highest_ratio, item_id, unit_id);
                let low_entry = low_rates.entry(item_id.clone()).or_insert([0.0; 3]);
                low_entry[idx] = lo;
                let high_entry = high_rates.entry(item_id.clone()).or_insert([0.0; 3]);
                high_entry[idx] = hi;
            }
        }
    }
    if rates.is_empty() {
        return Err(format!("no exchange data for {league}"));
    }
    Ok(ExchangeDigest {
        league: league.to_string(),
        hour,
        rates,
        volumes,
        unit_volumes,
        unit_stocks,
        item_stocks,
        low_rates,
        high_rates,
    })
}

/// Trade leagues poe.ninja has prices for (current league, its hardcore version, Standard…).
#[tauri::command]
pub async fn price_leagues() -> Result<Value, String> {
    let url = reqwest::Url::parse(&format!("{API}/data/index-state")).map_err(|e| e.to_string())?;
    let state = get(url).await?;
    Ok(state.get("economyLeagues").cloned().unwrap_or(Value::Array(Vec::new())))
}

/// One exchange price overview of a league: items, their value in the primary currency, and its rates.
#[tauri::command]
pub async fn price_overview(league: String, category: String) -> Result<Value, String> {
    if !CATEGORIES.contains(&category.as_str()) {
        return Err(format!("unknown price category {category}"));
    }
    let url = reqwest::Url::parse_with_params(
        &format!("{API}/economy/exchange/current/overview"),
        &[("league", league.as_str()), ("type", category.as_str())],
    )
    .map_err(|e| e.to_string())?;
    get(url).await
}

/// One unique item overview of a league from poe.ninja's PoE2 stash item endpoint.
#[tauri::command]
pub async fn price_unique_overview(league: String, category: String) -> Result<Value, String> {
    if !UNIQUE_CATEGORIES.contains(&category.as_str()) {
        return Err(format!("unknown unique price category {category}"));
    }
    let url = reqwest::Url::parse_with_params(
        &format!("{API}/economy/stash/current/item/overview"),
        &[("league", league.as_str()), ("type", category.as_str())],
    )
    .map_err(|e| e.to_string())?;
    get(url).await
}

/// Latest completed hourly GGG Currency Exchange digest for one league (direct pair rates).
#[tauri::command]
pub async fn price_exchange_digest(league: String) -> Result<ExchangeDigest, String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let current_hour = (now / 3600) * 3600;
    let mut last_err = "exchange digest unavailable".to_string();
    for offset in [3600_u64, 7200, 10800] {
        let ts = current_hour.saturating_sub(offset);
        let url = reqwest::Url::parse(&format!("{EXCHANGE_API}/{ts}")).map_err(|e| e.to_string())?;
        let response = match client()?.get(url).send().await {
            Ok(resp) => resp,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        if !response.status().is_success() {
            last_err = format!("GGG exchange answered {}", response.status());
            continue;
        }
        let body = match response.bytes().await {
            Ok(bytes) => bytes,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        match parse_exchange_digest(&league, ts, &body) {
            Ok(digest) => return Ok(digest),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_direct_exchange_pairs_for_matching_league() {
        let hour = 1_767_052_800_u64;
        let payload = serde_json::json!({
            "next_change_id": hour + 3600,
            "markets": [
                {
                    "league": "Conquerors of Wraeclast",
                    "market_pair": [
                        "Metadata/Items/Currency/CurrencyModValues",
                        "Metadata/Items/Currency/CurrencyAddModToRare"
                    ],
                    "volume_traded": {
                        "Metadata/Items/Currency/CurrencyModValues": 100,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 31400
                    },
                    "lowest_stock": {
                        "Metadata/Items/Currency/CurrencyModValues": 12,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 4000
                    },
                    "highest_stock": {
                        "Metadata/Items/Currency/CurrencyModValues": 25,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 7500
                    },
                    "lowest_ratio": {
                        "Metadata/Items/Currency/CurrencyModValues": 1,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 300
                    },
                    "highest_ratio": {
                        "Metadata/Items/Currency/CurrencyModValues": 1,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 325
                    }
                },
                {
                    "league": "Conquerors of Wraeclast",
                    "market_pair": [
                        "Metadata/Items/Currency/CurrencyModValues",
                        "Metadata/Items/Currency/CurrencyRerollRare"
                    ],
                    "volume_traded": {
                        "Metadata/Items/Currency/CurrencyModValues": 50,
                        "Metadata/Items/Currency/CurrencyRerollRare": 5000
                    }
                },
                {
                    "league": "Standard",
                    "market_pair": [
                        "Metadata/Items/Currency/CurrencyModValues",
                        "Metadata/Items/Currency/CurrencyAddModToRare"
                    ],
                    "volume_traded": {
                        "Metadata/Items/Currency/CurrencyModValues": 10,
                        "Metadata/Items/Currency/CurrencyAddModToRare": 9990
                    }
                }
            ]
        });
        let parsed = parse_exchange_digest(
            "Conquerors of Wraeclast",
            hour,
            payload.to_string().as_bytes(),
        )
        .expect("parsed digest");
        let div = parsed.rates["Metadata/Items/Currency/CurrencyModValues"];
        assert!((div[0] - 314.0).abs() < 1e-6);
        assert!((div[1] - 100.0).abs() < 1e-6);
        assert_eq!(div[2], 0.0);
        let div_vol = parsed.volumes["Metadata/Items/Currency/CurrencyModValues"];
        assert_eq!(div_vol, [100, 50, 0]);
        let div_uvol = parsed.unit_volumes["Metadata/Items/Currency/CurrencyModValues"];
        assert_eq!(div_uvol, [31400, 5000, 0]);
        let div_ustock = parsed.unit_stocks["Metadata/Items/Currency/CurrencyModValues"];
        assert_eq!(div_ustock, [7500, 0, 0]);
        let div_istock = parsed.item_stocks["Metadata/Items/Currency/CurrencyModValues"];
        assert_eq!(div_istock, [25, 0, 0]);
        let div_lo = parsed.low_rates["Metadata/Items/Currency/CurrencyModValues"];
        let div_hi = parsed.high_rates["Metadata/Items/Currency/CurrencyModValues"];
        assert!((div_lo[0] - 300.0).abs() < 1e-6);
        assert!((div_hi[0] - 325.0).abs() < 1e-6);
        // Symmetric entry: Exalted Orb in Divine Orbs (ratios invert cleanly so lo <= hi).
        let ex = parsed.rates["Metadata/Items/Currency/CurrencyAddModToRare"];
        assert!((ex[2] - (1.0 / 314.0)).abs() < 1e-9);
        let ex_vol = parsed.volumes["Metadata/Items/Currency/CurrencyAddModToRare"];
        assert_eq!(ex_vol, [0, 0, 31400]);
        let ex_uvol = parsed.unit_volumes["Metadata/Items/Currency/CurrencyAddModToRare"];
        assert_eq!(ex_uvol, [0, 0, 100]);
        let ex_ustock = parsed.unit_stocks["Metadata/Items/Currency/CurrencyAddModToRare"];
        assert_eq!(ex_ustock, [0, 0, 25]);
        let ex_lo = parsed.low_rates["Metadata/Items/Currency/CurrencyAddModToRare"];
        let ex_hi = parsed.high_rates["Metadata/Items/Currency/CurrencyAddModToRare"];
        assert!((ex_lo[2] - (1.0 / 325.0)).abs() < 1e-9);
        assert!((ex_hi[2] - (1.0 / 300.0)).abs() < 1e-9);
    }

    #[test]
    fn rejects_incomplete_exchange_hour() {
        let hour = 1_767_052_800_u64;
        let payload = serde_json::json!({ "next_change_id": hour, "markets": [] });
        assert!(parse_exchange_digest("Standard", hour, payload.to_string().as_bytes()).is_err());
    }

    /// Reaches poe.ninja: run with `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn fetches_leagues_and_prices() {
        tauri::async_runtime::block_on(async {
            let leagues = price_leagues().await.expect("leagues");
            assert!(leagues.as_array().is_some_and(|l| !l.is_empty()));
            let overview = price_overview("Standard".into(), "Currency".into()).await.expect("overview");
            assert!(overview["lines"].as_array().is_some_and(|l| !l.is_empty()));
            assert!(price_overview("Standard".into(), "Other".into()).await.is_err());
        });
    }
}
