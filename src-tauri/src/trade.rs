//! Price check results from the official trade site (search, then fetch the cheapest listings), at
//! the addresses its own pages use: they aren't in GGG's list of documented APIs.
//! Called from here and not from the webview, which the trade site doesn't
//! allow (no CORS). Only on the user's request (opening the price check, or its Search button),
//! two requests a check, within the limits the trade site sends back in its headers.

use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri_plugin_http::reqwest;

const API: &str = "https://www.pathofexile.com/api/trade2";
/// Listings fetched in one request (the API's maximum).
const FETCH_MAX: usize = 10;

/// One limit: at most `max` requests in `period`.
#[derive(Clone, Copy)]
struct Rule {
    max: usize,
    period: Duration,
    /// Server-reported hit count at `learned_at` (from `X-Rate-Limit-*-State`).
    server_used: usize,
    learned_at: Option<Instant>,
}

/// The limits of one kind of request (search or fetch), as the trade site last gave them.
struct Limiter {
    rules: Vec<Rule>,
    sent: VecDeque<Instant>,
    blocked_until: Option<Instant>,
    /// Origin of the active block: "ggg", "cloudflare", "local", or "".
    block_source: String,
}

impl Limiter {
    fn new(rules: &[(usize, u64)]) -> Self {
        Self {
            rules: rules
                .iter()
                .map(|&(max, secs)| Rule { max, period: Duration::from_secs(secs), server_used: 0, learned_at: None })
                .collect(),
            sent: VecDeque::new(),
            blocked_until: None,
            block_source: String::new(),
        }
    }

    /// Effective request count for a rule: max of local timestamps and server-reported state.
    fn effective_used(&self, rule: &Rule, now: Instant) -> usize {
        let local = self.sent.iter().filter(|&&t| now.duration_since(t) < rule.period).count();
        if let Some(at) = rule.learned_at
            && now.duration_since(at) < rule.period
        {
            let after = self.sent.iter().filter(|&&t| t > at).count();
            return local.max(rule.server_used + after);
        }
        local
    }

    /// Seconds to wait before the next request, or None when it can go now.
    fn wait(&mut self, now: Instant) -> Option<u64> {
        if let Some(until) = self.blocked_until {
            if until > now {
                return Some((until - now).as_secs() + 1);
            }
            self.blocked_until = None;
            self.block_source.clear();
        }
        let longest = self.rules.iter().map(|r| r.period).max().unwrap_or_default();
        while self.sent.front().is_some_and(|&t| now.duration_since(t) > longest) {
            self.sent.pop_front();
        }
        self.rules
            .iter()
            .filter_map(|rule| {
                let used = self.effective_used(rule, now);
                // Keep extra safety margin on long rolling windows (>=5m) and 60s buckets so
                // DabloonPoe pauses before tripping GGG's 60s/600s 429 lockout.
                let margin = if rule.period.as_secs() >= 300 && rule.max >= 30 {
                    3
                } else if rule.period.as_secs() >= 60 && rule.max >= 10 {
                    2
                } else {
                    1
                };
                if used + margin < rule.max.max(2) {
                    return None;
                }
                let recent: Vec<_> = self.sent.iter().filter(|&&t| now.duration_since(t) < rule.period).collect();
                if let Some(&&oldest) = recent.first() {
                    let wait = (rule.period - now.duration_since(oldest)).as_secs() + 1;
                    // Never locally lock out longer than 60s on proactive throttling; re-evaluate as buckets drain.
                    Some(wait.min(60))
                } else if let Some(at) = rule.learned_at {
                    // Usage came from another tool / browser tab: pause briefly so the bucket can drain.
                    Some(((rule.period.saturating_sub(now.duration_since(at))).as_secs() + 1).min(10))
                } else {
                    Some(5)
                }
            })
            .max()
    }

    /// Atomically checks the rate limit and records a sent timestamp if allowed.
    fn try_acquire(&mut self, now: Instant) -> Result<(), (u64, String)> {
        if let Some(secs) = self.wait(now) {
            return Err((secs, self.block_source.clone()));
        }
        self.sent.push_back(now);
        Ok(())
    }

    /// Reads the limits from a response: "X-Rate-Limit-Ip: 5:10:60,15:60:300" (max:period:penalty).
    /// Returns true if GGG rate-limit headers were present (false on Cloudflare-only 429s).
    fn learn(&mut self, headers: &reqwest::header::HeaderMap, now: Instant, is_429: bool) -> bool {
        let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
        let Some(policies) = text("x-rate-limit-rules") else { return false };
        let mut rules = Vec::new();
        for policy in policies.split(',') {
            let policy = policy.trim();
            if policy.is_empty() { continue; }
            let parse = |s: String| -> Vec<Vec<u64>> {
                s.split(',').map(|r| r.split(':').filter_map(|n| n.parse().ok()).collect()).collect()
            };
            let limits = text(&format!("x-rate-limit-{policy}")).map(parse).unwrap_or_default();
            let states = text(&format!("x-rate-limit-{policy}-state")).map(parse).unwrap_or_default();
            for (i, limit) in limits.iter().enumerate() {
                let [max, period, ..] = limit[..] else { continue };
                let state = states.get(i).map(|s| &s[..]);
                let server_used = state.and_then(|s| s.first().copied()).unwrap_or(0) as usize;
                rules.push(Rule {
                    max: max as usize,
                    period: Duration::from_secs(period),
                    server_used,
                    learned_at: Some(now),
                });
                // On 429, Retry-After is authoritative (avoid overwriting a 60s Retry-After with a 600s penalty).
                if !is_429
                    && let Some(&[_, _, restricted]) = state
                    && restricted > 0
                {
                    let until = now + Duration::from_secs(restricted.min(60));
                    self.blocked_until = Some(self.blocked_until.map_or(until, |cur| cur.max(until)));
                    if self.block_source.is_empty() {
                        self.block_source = "ggg".into();
                    }
                }
            }
        }
        if !rules.is_empty() {
            self.rules = rules;
            return true;
        }
        false
    }

    /// Current usage of the tightest window, for the overlay's live rate-limit indicator.
    fn status(&mut self, now: Instant, bucket: &str) -> RateLimitStatus {
        let blocked_secs = self.blocked_until.and_then(|u| (u > now).then(|| (u - now).as_secs() + 1)).unwrap_or(0);
        if blocked_secs == 0 && !self.block_source.is_empty() {
            self.block_source.clear();
        }
        let longest = self.rules.iter().map(|r| r.period).max().unwrap_or_default();
        while self.sent.front().is_some_and(|&t| now.duration_since(t) > longest) {
            self.sent.pop_front();
        }
        // Pick the rule with highest utilization (preferring shorter active windows on ties).
        let (used, max, period_secs) = self
            .rules
            .iter()
            .map(|r| (self.effective_used(r, now), r.max, r.period.as_secs()))
            .max_by(|a, b| {
                let ra = (a.0 as f64) / (a.1.max(1) as f64);
                let rb = (b.0 as f64) / (b.1.max(1) as f64);
                ra.partial_cmp(&rb).unwrap_or(std::cmp::Ordering::Equal).then_with(|| b.2.cmp(&a.2))
            })
            .unwrap_or((0, 15, 60));

        // Warn when a long rolling window (>= 5m, e.g. 30m/3h) is >= 85% full so users know
        // searching immediately after a short cooldown will re-trigger a 600s lockout.
        let window_warning = self
            .rules
            .iter()
            .filter(|r| r.period.as_secs() >= 300 && r.max >= 10)
            .map(|r| (self.effective_used(r, now), r.max, r.period.as_secs()))
            .filter(|&(u, m, _)| (u as f64) / (m.max(1) as f64) >= 0.85)
            .max_by(|a, b| {
                let ra = (a.0 as f64) / (a.1.max(1) as f64);
                let rb = (b.0 as f64) / (b.1.max(1) as f64);
                ra.partial_cmp(&rb).unwrap_or(std::cmp::Ordering::Equal)
            })
            .map(|(u, m, p)| {
                let mins = p / 60;
                let span = if mins >= 60 && mins % 60 == 0 { format!("{}h", mins / 60) } else { format!("{mins}m") };
                format!("{span} rolling window {u}/{m}")
            });

        RateLimitStatus {
            used,
            max,
            period_secs,
            blocked_secs,
            bucket: bucket.into(),
            source: if blocked_secs > 0 { self.block_source.clone() } else { String::new() },
            window_warning,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RateLimitStatus {
    pub used: usize,
    pub max: usize,
    pub period_secs: u64,
    pub blocked_secs: u64,
    /// Which trade bucket is tightest or blocked: "search" or "fetch".
    pub bucket: String,
    /// Origin of an active lockout: "ggg", "cloudflare", "local", or "".
    pub source: String,
    /// Set when a long rolling window (>=5m) is >=85% full.
    pub window_warning: Option<String>,
}

/// Picks whichever of Search or Fetch is blocked longer (or has higher utilization / long-window warning).
fn pick_status(search: RateLimitStatus, fetch: RateLimitStatus) -> RateLimitStatus {
    if search.blocked_secs != fetch.blocked_secs {
        return if fetch.blocked_secs > search.blocked_secs { fetch } else { search };
    }
    let rs = (search.used as f64) / (search.max.max(1) as f64);
    let rf = (fetch.used as f64) / (fetch.max.max(1) as f64);
    if rf > rs + 1e-9 {
        fetch
    } else if rs > rf + 1e-9 {
        search
    } else if fetch.window_warning.is_some() && search.window_warning.is_none() {
        fetch
    } else {
        search
    }
}

#[tauri::command]
pub fn trade_rate_limit() -> RateLimitStatus {
    let now = Instant::now();
    let mut limits = LIMITS.lock().unwrap_or_else(|e| e.into_inner());
    let limits = limits.get_or_insert_with(default_limits);
    pick_status(limits.search.status(now, "search"), limits.fetch.status(now, "fetch"))
}

struct Limits {
    search: Limiter,
    fetch: Limiter,
}

fn default_limits() -> Limits {
    // Until the site tells its own: about what it allows today, on the safe side.
    Limits {
        search: Limiter::new(&[(5, 10), (15, 60), (30, 300)]),
        fetch: Limiter::new(&[(12, 4), (16, 12)]),
    }
}

/// The kinds of request, each with its own limits on the trade site.
#[derive(Clone, Copy)]
enum Kind {
    Search,
    Fetch,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Kind::Search => "search",
            Kind::Fetch => "fetch",
        }
    }
}

static LIMITS: Mutex<Option<Limits>> = Mutex::new(None);

fn with_limiter<T>(kind: Kind, f: impl FnOnce(&mut Limiter) -> T) -> T {
    let mut limits = LIMITS.lock().unwrap_or_else(|e| e.into_inner());
    let limits = limits.get_or_insert_with(default_limits);
    f(match kind {
        Kind::Search => &mut limits.search,
        Kind::Fetch => &mut limits.fetch,
    })
}

/// How DabloonPoe identifies itself to pathofexile.com (the data scripts: scripts/user-agent.mjs).
///
/// GGG's rule (https://www.pathofexile.com/developer/docs, "User Agent") asks for
/// `OAuth {$clientId}/{$version} (contact: {$contact}) ...`. The `OAuth {$clientId}` part can't be met:
/// DabloonPoe has no client id, as GGG doesn't take new applications at the moment, and a made-up one
/// would be false. If GGG registers the app, the format must become `OAuth {clientId}/…`.
const USER_AGENT: &str = concat!("DabloonPoe/", env!("CARGO_PKG_VERSION"), " (contact: https://github.com/WhisCatz/DabloonPoe)");

fn builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(15))
}

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

/// Reuses one persistent HTTP client (connection pooling + TLS/HTTP2 reuse) across trade calls.
fn client() -> Result<reqwest::Client, String> {
    CLIENT.get_or_init(|| builder().build().map_err(|e| e.to_string())).clone()
}

/// Sends one request within the limits, or says how long to wait.
async fn send(kind: Kind, request: reqwest::RequestBuilder) -> Result<Value, String> {
    let (status, body) = ask(kind, request).await?;
    read(status, &body)
}

fn read(status: reqwest::StatusCode, body: &[u8]) -> Result<Value, String> {
    let json: Value = serde_json::from_slice(body).map_err(|_| format!("the trade site answered {status}"))?;
    if !status.is_success() {
        let message = json["error"]["message"].as_str().unwrap_or("error");
        return Err(format!("the trade site answered {status}: {message}"));
    }
    Ok(json)
}

fn header_summary(headers: &reqwest::header::HeaderMap) -> String {
    let get = |k: &str| headers.get(k).and_then(|v| v.to_str().ok()).unwrap_or("-");
    format!(
        "rules={} ip={} ip-state={} retry-after={}",
        get("x-rate-limit-rules"),
        get("x-rate-limit-ip"),
        get("x-rate-limit-ip-state"),
        get("retry-after"),
    )
}

async fn ask(kind: Kind, request: reqwest::RequestBuilder) -> Result<(reqwest::StatusCode, Vec<u8>), String> {
    if let Err((secs, source)) = with_limiter(kind, |l| l.try_acquire(Instant::now())) {
        return Err(match source.as_str() {
            "cloudflare" => format!("wait:cf:{secs}"),
            "ggg" => format!("wait:ggg:{secs}"),
            _ => format!("wait:{secs}"),
        });
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let now = Instant::now();
    let status = response.status();
    let is_429 = status.as_u16() == 429;
    let has_ggg_rules = with_limiter(kind, |l| l.learn(response.headers(), now, is_429));
    if is_429 {
        let secs = response.headers().get("retry-after").and_then(|v| v.to_str().ok()?.parse().ok()).unwrap_or(60);
        let source = if has_ggg_rules { "ggg" } else { "cloudflare" };
        crate::debug::line(format!("[trade] {} 429 ({source}) {}", kind.label(), header_summary(response.headers())));
        with_limiter(kind, |l| {
            l.blocked_until = Some(now + Duration::from_secs(secs));
            l.block_source = source.into();
        });
        return Err(if has_ggg_rules { format!("wait:ggg:{secs}") } else { format!("wait:cf:{secs}") });
    }
    let st = with_limiter(kind, |l| l.status(now, kind.label()));
    if st.max > 0 && (st.used as f64) / (st.max as f64) >= 0.7 || st.window_warning.is_some() {
        crate::debug::line(format!("[trade] {} limit {}", kind.label(), header_summary(response.headers())));
    }
    Ok((status, response.bytes().await.map_err(|e| e.to_string())?.to_vec()))
}

/// Formats a valid `POESESSID=...` Cookie header value, or None if empty or unsafe.
fn session_cookie(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let value = trimmed
        .strip_prefix("POESESSID=")
        .or_else(|| trimmed.strip_prefix("poesessid="))
        .unwrap_or(trimmed)
        .trim();
    if value.is_empty() || !value.bytes().all(|b| b.is_ascii_graphic() && b != b';') {
        return None;
    }
    Some(format!("POESESSID={value}"))
}

fn with_session(request: reqwest::RequestBuilder, poesessid: &str) -> reqwest::RequestBuilder {
    match session_cookie(poesessid) {
        Some(cookie) => request.header("Cookie", cookie),
        None => request,
    }
}

/// Searches the trade site: { id, total, result: [listing ids, cheapest first] }.
#[tauri::command]
pub async fn trade_search(app: tauri::AppHandle, league: String, query: Value) -> Result<Value, String> {
    let url = format!("{API}/search/poe2/{}", urlencode(&league));
    let poesessid = crate::settings::current(&app).trade.poesessid;
    crate::debug::line(format!("[trade] search in {league}"));
    let req = with_session(
        client()?.post(url).header("Content-Type", "application/json").body(query.to_string()),
        &poesessid,
    );
    let result = send(Kind::Search, req).await?;
    crate::debug::line(format!("[trade] {} results", result["total"]));
    Ok(result)
}

/// The listings (price, seller, item) of up to 10 ids of a search.
#[tauri::command]
pub async fn trade_fetch(app: tauri::AppHandle, search_id: String, ids: Vec<String>) -> Result<Value, String> {
    if ids.is_empty() || ids.len() > FETCH_MAX || !ids.iter().chain([&search_id]).all(|s| s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')) {
        return Err("bad listing ids".into());
    }
    let url = format!("{API}/fetch/{}?query={search_id}", ids.join(","));
    let poesessid = crate::settings::current(&app).trade.poesessid;
    let req = with_session(client()?.get(&url), &poesessid);
    Ok(send(Kind::Fetch, req).await?["result"].take())
}

fn urlencode(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_before_the_limit() {
        let now = Instant::now();
        let mut limiter = Limiter::new(&[(3, 10)]);
        assert_eq!(limiter.wait(now), None);
        limiter.sent.push_back(now);
        assert_eq!(limiter.wait(now), None);
        limiter.sent.push_back(now);
        // 2 sent of 3: the margin keeps the third for the user's own use of the site.
        assert_eq!(limiter.wait(now + Duration::from_secs(1)), Some(10));
        assert_eq!(limiter.wait(now + Duration::from_secs(11)), None);
    }

    #[test]
    fn try_acquire_is_atomic_and_preserves_block_source() {
        let now = Instant::now();
        let mut limiter = Limiter::new(&[(3, 10)]);
        assert_eq!(limiter.try_acquire(now), Ok(()));
        assert_eq!(limiter.try_acquire(now), Ok(()));
        assert_eq!(limiter.sent.len(), 2);

        // Next call hits the local safety margin: must fail without recording a 3rd timestamp.
        let err = limiter.try_acquire(now + Duration::from_secs(1)).unwrap_err();
        assert_eq!(err, (10, String::new()));
        assert_eq!(limiter.sent.len(), 2);

        // Active server lockout must return both wait duration and block_source in one step.
        limiter.blocked_until = Some(now + Duration::from_secs(45));
        limiter.block_source = "cloudflare".into();
        let err = limiter.try_acquire(now + Duration::from_secs(20)).unwrap_err();
        assert_eq!(err, (26, "cloudflare".into()));
        assert_eq!(limiter.sent.len(), 2);
    }

    #[test]
    fn syncs_server_state_to_avoid_penalty() {
        let now = Instant::now();
        let mut limiter = Limiter::new(&[(5, 10)]);
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert("x-rate-limit-rules", "Ip".parse().unwrap());
        headers.insert("x-rate-limit-ip", "5:10:60,15:60:120".parse().unwrap());
        headers.insert("x-rate-limit-ip-state", "4:10:0,4:60:0".parse().unwrap());
        assert!(limiter.learn(&headers, now, false));
        // Server says 4/5 used in 10s -> must pause briefly before hitting 5/5 + 60s penalty.
        assert!(limiter.wait(now + Duration::from_secs(1)).is_some());
        assert_eq!(limiter.status(now + Duration::from_secs(1), "search").used, 4);
    }

    #[test]
    fn warns_on_long_rolling_window_and_detects_missing_ggg_headers() {
        let now = Instant::now();
        let mut limiter = Limiter::new(&[(5, 10)]);
        let empty = reqwest::header::HeaderMap::new();
        assert!(!limiter.learn(&empty, now, true));

        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert("x-rate-limit-rules", "Ip".parse().unwrap());
        headers.insert("x-rate-limit-ip", "5:10:60,180:1800:600".parse().unwrap());
        headers.insert("x-rate-limit-ip-state", "1:10:0,160:1800:0".parse().unwrap());
        assert!(limiter.learn(&headers, now, false));
        let st = limiter.status(now + Duration::from_secs(1), "search");
        assert_eq!(st.window_warning.as_deref(), Some("30m rolling window 160/180"));
    }

    #[test]
    fn pick_status_surfaces_fetch_when_blocked_or_tighter() {
        let search = RateLimitStatus { used: 2, max: 15, period_secs: 60, blocked_secs: 0, bucket: "search".into(), source: String::new(), window_warning: None };
        let fetch_tight = RateLimitStatus { used: 10, max: 12, period_secs: 4, blocked_secs: 0, bucket: "fetch".into(), source: String::new(), window_warning: None };
        assert_eq!(pick_status(search.clone(), fetch_tight).bucket, "fetch");

        let fetch_blocked = RateLimitStatus { used: 12, max: 12, period_secs: 4, blocked_secs: 600, bucket: "fetch".into(), source: "ggg".into(), window_warning: None };
        let chosen = pick_status(search, fetch_blocked);
        assert_eq!(chosen.bucket, "fetch");
        assert_eq!(chosen.blocked_secs, 600);
        assert_eq!(chosen.source, "ggg");
    }

    /// Read from a local server standing for the site: nothing is sent to pathofexile.com.
    #[test]
    fn identifies_itself() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        let received = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0; 1024];
            while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                let read = stream.read(&mut chunk).unwrap();
                assert!(read > 0, "the request was cut");
                request.extend_from_slice(&chunk[..read]);
            }
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8(request).unwrap()
        });
        tauri::async_runtime::block_on(async { client().unwrap().get(url).send().await }).unwrap();
        let request = received.join().unwrap();
        let agents: Vec<_> = request.lines().filter_map(|l| l.split_once(": ").filter(|(name, _)| name.eq_ignore_ascii_case("user-agent"))).map(|(_, value)| value).collect();
        let version = env!("CARGO_PKG_VERSION");
        assert_eq!(agents, [format!("DabloonPoe/{version} (contact: https://github.com/WhisCatz/DabloonPoe)")]);
        // No registration with GGG to claim, no browser to pretend to be.
        assert!(!agents[0].contains("OAuth") && !agents[0].contains("Mozilla"));
    }

    #[test]
    fn encodes_the_league() {
        assert_eq!(urlencode("Conquerors of Wraeclast"), "Conquerors%20of%20Wraeclast");
    }

    #[test]
    fn formats_valid_session_cookie_only() {
        assert_eq!(session_cookie("  abc123def456  "), Some("POESESSID=abc123def456".into()));
        assert_eq!(session_cookie("POESESSID=abc123def456"), Some("POESESSID=abc123def456".into()));
        assert_eq!(session_cookie("poesessid=abc123def456"), Some("POESESSID=abc123def456".into()));
        assert_eq!(session_cookie(""), None);
        assert_eq!(session_cookie("   "), None);
        assert_eq!(session_cookie("abc; evil=1"), None);
        assert_eq!(session_cookie("abc\r\nX-Injected: 1"), None);
        assert_eq!(session_cookie("abc def"), None);
    }
}
