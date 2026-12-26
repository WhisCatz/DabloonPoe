// No console window, in release and development builds alike. Run from `tauri dev`, the app
// still writes its logs to that terminal (it inherits its output).
#![windows_subsystem = "windows"]

fn main() {
    dabloon_poe_lib::run()
}
