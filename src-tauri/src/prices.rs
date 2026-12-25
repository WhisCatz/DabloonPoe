//! Prices from poe.ninja's public PoE2 API (economy overviews). Fetched here and not in the
//! webview, which poe.ninja doesn't allow (no CORS). Read-only, a few requests an hour at most.

use std::sync::OnceLock;

use serde_json::Value;
use tauri_plugin_http::reqwest;

const API: &str = "https://poe.ninja/poe2/api";
/// Exchange overviews: every stackable category of poe.ninja's PoE2 economy (currency, fragments,
/// abyssal bones, uncut and lineage gems, essences, soul cores, idols, runes, omens, expedition,
/// liquid emotions, catalysts, verisium, forgemarks).
const CATEGORIES: [&str; 15] = ["Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores", "Idols", "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks"];
/// Stash item overviews: unique equipment/jewel/relic/tablet categories on poe.ninja's PoE2 economy.
const UNIQUE_CATEGORIES: [&str; 8] = ["UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels", "UniqueSanctumRelics", "UniqueTablets"];

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn client() -> Result<reqwest::Client, String> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("DabloonPoe/", env!("CARGO_PKG_VERSION"), " (contact: https://github.com/WhisCatz/DabloonPoe)"))
                .timeout(std::time::Duration::from_secs(15))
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

#[cfg(test)]
mod tests {
    use super::*;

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
