//! The crafts and trades the user saved by name (Advanced Crafting, Advanced Trading). Kept in their
//! own file, saved.json beside settings.json, so that a long list never weighs on the settings.
//! An entry is only stored here: the views make it and read it back (src/item/saved-work.ts). What
//! this version can't read stays in the file as it is.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::log;

/// Format of the file.
const VERSION: u64 = 1;
const KINDS: [&str; 2] = ["craft", "trade"];
/// One read or change at a time: two pinned windows can save together.
static LOCK: Mutex<()> = Mutex::new(());

/// Where the entries come from.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Saved,
    /// saved.json was damaged or gone: the copy made before the last change.
    Backup,
    /// saved.json was damaged and there is no copy.
    Lost,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct List {
    /// The entries of one kind without what they hold (`data`), read by `saved_get`.
    pub entries: Vec<Value>,
    /// Entries of the file no list can show; kept.
    pub unreadable: usize,
    pub source: Source,
}

struct File {
    root: Value,
    source: Source,
}

impl File {
    fn entries(&mut self) -> &mut Vec<Value> {
        self.root["entries"].as_array_mut().expect("checked when read")
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map(|dir| dir.join("saved.json")).map_err(|e| e.to_string())
}

fn text<'a>(entry: &'a Value, key: &str) -> Option<&'a str> {
    entry.get(key).and_then(Value::as_str).filter(|s| !s.trim().is_empty())
}
fn listable(entry: &Value) -> bool {
    text(entry, "id").is_some() && text(entry, "name").is_some() && text(entry, "kind").is_some_and(|k| KINDS.contains(&k))
}

/// The file's content; None when it is missing. An error only when it can't be read now (held by
/// another program): nothing must be written over it then.
fn read_one(path: &Path) -> Result<Option<Result<Value, ()>>, String> {
    let mut last = String::new();
    for attempt in 0..5 {
        if attempt > 0 {
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        match fs::read(path) {
            Ok(bytes) => {
                let root: Option<Value> = serde_json::from_slice(&bytes).ok();
                return Ok(Some(root.filter(|r| r.get("entries").is_some_and(Value::is_array)).ok_or(())));
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => last = e.to_string(),
        }
    }
    Err(format!("saved.json can't be read ({last})"))
}

fn read(path: &Path) -> Result<File, String> {
    let main = read_one(path)?;
    let damaged = matches!(main, Some(Err(())));
    if let Some(Ok(root)) = main {
        return Ok(File { root, source: Source::Saved });
    }
    if damaged {
        fs::copy(path, path.with_file_name("saved.broken.json")).map_err(|e| e.to_string())?;
        log::line("Saved crafts and trades: saved.json unreadable, kept as saved.broken.json.");
    }
    if let Some(Ok(root)) = read_one(&path.with_file_name("saved.backup.json"))? {
        return Ok(File { root, source: Source::Backup });
    }
    Ok(File { root: json!({ "version": VERSION, "entries": [] }), source: if damaged { Source::Lost } else { Source::Saved } })
}

fn change<T>(path: &Path, change: impl FnOnce(&mut Vec<Value>) -> Result<T, String>) -> Result<T, String> {
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = read(path)?;
    let result = change(file.entries())?;
    // The copy is always one that could be read.
    if file.source == Source::Saved && path.exists() {
        fs::copy(path, path.with_file_name("saved.backup.json")).map_err(|e| e.to_string())?;
    }
    crate::settings::write_file(path, &serde_json::to_string(&file.root).map_err(|e| e.to_string())?)?;
    Ok(result)
}

fn list(path: &Path, kind: &str) -> Result<List, String> {
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = read(path)?;
    let source = file.source;
    let mut all = std::mem::take(file.entries());
    let unreadable = all.iter().filter(|e| !listable(e)).count();
    all.retain(|e| listable(e) && text(e, "kind") == Some(kind));
    for entry in &mut all {
        entry.as_object_mut().map(|o| o.remove("data"));
    }
    Ok(List { entries: all, unreadable, source })
}

fn get(path: &Path, id: &str) -> Result<Value, String> {
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    read(path)?.entries().iter().find(|e| listable(e) && text(e, "id") == Some(id)).cloned().ok_or_else(gone)
}
fn gone() -> String {
    "This saved entry is no longer there.".into()
}

fn put(path: &Path, entry: Value) -> Result<(), String> {
    if !listable(&entry) {
        return Err("This can't be saved: it has no name.".into());
    }
    change(path, |entries| {
        match entries.iter_mut().find(|e| text(e, "id") == text(&entry, "id")) {
            Some(old) => *old = entry,
            None => entries.push(entry),
        }
        Ok(())
    })
}

fn rename(path: &Path, id: &str, name: &str) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("This can't be saved: it has no name.".into());
    }
    change(path, |entries| {
        let entry = entries.iter_mut().find(|e| listable(e) && text(e, "id") == Some(id)).ok_or_else(gone)?;
        entry["name"] = name.trim().into();
        Ok(())
    })
}

fn delete(path: &Path, id: &str) -> Result<(), String> {
    change(path, |entries| {
        entries.retain(|e| text(e, "id") != Some(id));
        Ok(())
    })
}

/// Entries of an imported file, added to the ones there: nothing is replaced. The same entry twice is
/// added once; another version of an entry gets its own id. Returns how many were added.
fn add(path: &Path, imported: Vec<Value>) -> Result<usize, String> {
    change(path, |entries| {
        let mut added = 0;
        for mut entry in imported.into_iter().filter(listable) {
            let base = text(&entry, "id").unwrap_or_default().to_string();
            let mut n = 1;
            loop {
                entry["id"] = if n == 1 { base.clone() } else { format!("{base}-{n}") }.into();
                match entries.iter().find(|e| e.get("id") == entry.get("id")) {
                    Some(same) if *same == entry => break,
                    Some(_) => n += 1,
                    None => {
                        entries.push(entry);
                        added += 1;
                        break;
                    }
                }
            }
        }
        Ok(added)
    })
}

/// The entries for an exported file. `account`: the user's own account name, taken out of the
/// searches when personal data is left out.
pub fn export(app: &AppHandle, account: Option<&str>) -> Result<Vec<Value>, String> {
    let _lock = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut entries = std::mem::take(read(&path(app)?)?.entries());
    entries.retain(listable);
    if let Some(own) = account.map(account_name).filter(|a| !a.is_empty()) {
        entries.iter_mut().for_each(|e| forget_account(e, &own));
    }
    Ok(entries)
}
/// "Name#1234" → "name".
fn account_name(account: &str) -> String {
    account.split('#').next().unwrap_or_default().trim().to_lowercase()
}
fn forget_account(value: &mut Value, own: &str) {
    match value {
        Value::Object(map) => {
            for (key, v) in map.iter_mut() {
                match v {
                    // The exchange's seller is a text; the item search's, a filter: { input }.
                    Value::String(s) if (key == "account" || key == "input") && account_name(s) == own => s.clear(),
                    v => forget_account(v, own),
                }
            }
        }
        Value::Array(list) => list.iter_mut().for_each(|v| forget_account(v, own)),
        _ => {}
    }
}

/// The entries of a backup file that can be added.
pub fn importable(saved: Option<&Value>) -> Vec<Value> {
    saved.and_then(Value::as_array).map(|a| a.iter().filter(|e| listable(e)).cloned().collect()).unwrap_or_default()
}
pub fn import(app: &AppHandle, entries: Vec<Value>) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    let added = add(&path(app)?, entries)?;
    log::line(format!("Saved crafts and trades: {added} imported."));
    changed(app);
    Ok(())
}

/// The lists shown read again, in every window.
fn changed(app: &AppHandle) {
    let _ = app.emit("saved-changed", ());
}
fn told(app: &AppHandle, result: Result<(), String>) -> Result<(), String> {
    match &result {
        Ok(()) => changed(app),
        Err(e) => log::line(format!("Saved crafts and trades: change NOT saved: {e}")),
    }
    result
}

#[tauri::command(async)]
pub fn saved_list(app: AppHandle, kind: String) -> Result<List, String> {
    list(&path(&app)?, &kind)
}
#[tauri::command(async)]
pub fn saved_get(app: AppHandle, id: String) -> Result<Value, String> {
    get(&path(&app)?, &id)
}
/// Adds an entry, or replaces the one with its id.
#[tauri::command(async)]
pub fn saved_put(app: AppHandle, entry: Value) -> Result<(), String> {
    told(&app, put(&path(&app)?, entry))
}
#[tauri::command(async)]
pub fn saved_rename(app: AppHandle, id: String, name: String) -> Result<(), String> {
    told(&app, rename(&path(&app)?, &id, &name))
}
#[tauri::command(async)]
pub fn saved_delete(app: AppHandle, id: String) -> Result<(), String> {
    told(&app, delete(&path(&app)?, &id))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder of its own, removed at the end.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("dabloonpoe-saved-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
        fn file(&self) -> PathBuf {
            self.0.join("saved.json")
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn entry(id: &str, kind: &str, name: &str) -> Value {
        json!({ "id": id, "kind": kind, "name": name, "version": 1, "data": { "big": [1, 2, 3] } })
    }
    fn names(path: &Path, kind: &str) -> Vec<String> {
        list(path, kind).unwrap().entries.iter().map(|e| text(e, "name").unwrap().to_string()).collect()
    }

    #[test]
    fn entries_are_kept_by_kind_and_read_back_whole() {
        let folder = Folder::new("kinds");
        let file = folder.file();
        assert!(names(&file, "craft").is_empty());
        put(&file, entry("a", "craft", "Gloves")).unwrap();
        // Same name: another entry.
        put(&file, entry("b", "craft", "Gloves")).unwrap();
        put(&file, entry("c", "trade", "Rings")).unwrap();
        assert_eq!(names(&file, "craft"), ["Gloves", "Gloves"]);
        assert_eq!(names(&file, "trade"), ["Rings"]);
        assert!(list(&file, "trade").unwrap().entries[0].get("data").is_none());
        assert_eq!(get(&file, "c").unwrap(), entry("c", "trade", "Rings"));

        rename(&file, "b", " Better gloves ").unwrap();
        put(&file, json!({ "id": "a", "kind": "craft", "name": "Replaced", "data": 2 })).unwrap();
        assert_eq!(names(&file, "craft"), ["Replaced", "Better gloves"]);
        assert_eq!(get(&file, "b").unwrap()["data"], json!({ "big": [1, 2, 3] }));
        delete(&file, "a").unwrap();
        assert_eq!(names(&file, "craft"), ["Better gloves"]);
        assert!(get(&file, "a").is_err() && rename(&file, "a", "x").is_err());
        assert!(rename(&file, "b", "  ").is_err() && put(&file, json!({ "id": "z", "kind": "craft" })).is_err());
    }

    #[test]
    fn a_damaged_entry_stays_and_hides_no_other() {
        let folder = Folder::new("entry");
        let file = folder.file();
        fs::write(&file, json!({ "version": 1, "later": true, "entries": [7, { "id": "x" }, entry("a", "craft", "Good")] }).to_string()).unwrap();
        let shown = list(&file, "craft").unwrap();
        assert_eq!((shown.entries.len(), shown.unreadable, shown.source), (1, 2, Source::Saved));
        put(&file, entry("b", "craft", "New")).unwrap();
        let root: Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(root["entries"].as_array().unwrap().len(), 4);
        assert_eq!((&root["entries"][0], &root["later"]), (&json!(7), &json!(true)));
    }

    #[test]
    fn a_damaged_file_is_kept_and_the_last_copy_used() {
        let folder = Folder::new("file");
        let file = folder.file();
        fs::write(&file, "{ cut").unwrap();
        assert_eq!(list(&file, "craft").unwrap().source, Source::Lost);
        assert_eq!(fs::read_to_string(folder.0.join("saved.broken.json")).unwrap(), "{ cut");
        put(&file, entry("a", "craft", "One")).unwrap();
        put(&file, entry("b", "craft", "Two")).unwrap();
        fs::write(&file, "{ cut again").unwrap();
        let shown = list(&file, "craft").unwrap();
        assert_eq!((shown.entries.len(), shown.source), (1, Source::Backup));
        // The damaged file never replaces the good copy.
        put(&file, entry("c", "craft", "Three")).unwrap();
        assert_eq!(names(&file, "craft"), ["One", "Three"]);
        assert!(fs::read_to_string(folder.0.join("saved.backup.json")).unwrap().contains("One"));
    }

    #[test]
    fn an_import_adds_and_never_replaces() {
        let folder = Folder::new("import");
        let file = folder.file();
        put(&file, entry("a", "craft", "Mine")).unwrap();
        let other = entry("a", "craft", "From the file");
        let imported = vec![entry("a", "craft", "Mine"), other, entry("b", "trade", "New"), json!(3)];
        assert_eq!(add(&file, imported.clone()).unwrap(), 2);
        assert_eq!(names(&file, "craft"), ["Mine", "From the file"]);
        // The same file again: nothing twice.
        assert_eq!(add(&file, imported).unwrap(), 0);
        assert_eq!(names(&file, "trade"), ["New"]);
    }

    #[test]
    fn the_own_account_leaves_an_export() {
        let mut e = json!({ "name": "Me", "data": {
            "search": { "filters": { "trade_filters": { "account": { "input": "me#1234" } } } },
            "exchange": { "account": "Someone" },
        } });
        forget_account(&mut e, &account_name("Me#1234"));
        assert_eq!(e["data"]["search"]["filters"]["trade_filters"]["account"]["input"], "");
        assert_eq!((&e["data"]["exchange"]["account"], &e["name"]), (&json!("Someone"), &json!("Me")));
    }
}
