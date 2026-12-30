/// The app's own commands (the ones of `generate_handler!` in lib.rs). Declared here, a window can
/// only call those its file in capabilities/ allows; src/permissions.test.ts checks the lists.
const COMMANDS: &[&str] = &[
    "show_overlay",
    "hide_overlay",
    "overlay_max_height",
    "set_overlay_pinned",
    "remember_overlay_position",
    "fit_overlay_height",
    "overlay_ready",
    "show_labels",
    "hide_labels",
    "trade_search",
    "trade_fetch",
    "trade_rate_limit",
    "price_leagues",
    "price_overview",
    "price_unique_overview",
    "price_exchange_digest",
    "open_options",
    "back_to_overlay",
    "overlay_keyboard",
    "stash_store_get",
    "stash_store_save",
    "get_settings",
    "save_settings",
    "log_message",
    "report_crash",
    "take_pending_crash",
    "diagnostic_info",
    "debug_status",
    "debug_record",
    "debug_line",
    "debug_report",
    "open_debug_report",
    "app_build_info",
    "check_for_update",
    "install_update",
];

fn main() {
    let app = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("failed to run tauri-build");
}
