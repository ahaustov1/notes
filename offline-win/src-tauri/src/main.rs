#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Manager, State};

const LOCK_TTL_SECS: u64 = 45;

struct AppState {
    data_dir: PathBuf,
    client_id: String,
    user_label: String,
    held_lock_note_id: Mutex<Option<String>>,
}

#[derive(Serialize)]
struct ClientInfo {
    client_id: String,
    user_label: String,
    data_dir: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct LockInfo {
    note_id: String,
    user: String,
    client_id: String,
    updated_at: u64,
}

#[derive(Serialize)]
struct LockResponse {
    acquired: bool,
    owner_user: String,
    owner_client_id: String,
}

#[derive(Serialize)]
struct FullState {
    notes: Vec<Value>,
    note_links: Vec<Value>,
    graphs: Vec<Value>,
    locks: Vec<LockInfo>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn sanitize_id(id: &str) -> Result<String, String> {
    let clean: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if clean.is_empty() {
        return Err("Некорректный идентификатор".to_string());
    }
    Ok(clean)
}

fn ensure_subdirs(data_dir: &Path) {
    for sub in ["notes", "links", "graphs", "locks", "files"] {
        let p = data_dir.join(sub);
        if !p.exists() {
            let _ = fs::create_dir_all(&p);
        }
    }
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let portable = exe_dir.join("data");
            // Если папка data уже существует рядом с exe (в т.ч. в сети), всегда работаем с ней
            if portable.exists() {
                ensure_subdirs(&portable);
                return portable;
            }
            if fs::create_dir_all(&portable).is_ok() {
                let probe = portable.join(".write_test");
                if fs::write(&probe, b"ok").is_ok() {
                    let _ = fs::remove_file(&probe);
                    ensure_subdirs(&portable);
                    return portable;
                }
            }
        }
    }

    let base = std::env::var("LOCALAPPDATA")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());

    let fallback = base.join("BazaZnaniy").join("data");
    let _ = fs::create_dir_all(&fallback);
    ensure_subdirs(&fallback);
    fallback
}

fn atomic_write(path: &Path, content: &[u8], client_id: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("item");
    let tmp_path = path.with_file_name(format!(".{}.{}.tmp", file_name, client_id));
    fs::write(&tmp_path, content).map_err(|e| e.to_string())?;

    let mut last_err = String::new();
    for _ in 0..5 {
        match fs::rename(&tmp_path, path) {
            Ok(_) => return Ok(()),
            Err(e) => {
                last_err = e.to_string();
                std::thread::sleep(Duration::from_millis(60));
            }
        }
    }

    let res = fs::write(path, content).map_err(|e| format!("{}; fallback: {}", last_err, e));
    let _ = fs::remove_file(&tmp_path);
    res
}

fn migrate_legacy_db(data_dir: &Path, client_id: &str) {
    let legacy_path = data_dir.join("db.json");
    if !legacy_path.exists() {
        return;
    }

    let mig_lock = data_dir.join(".migrating.lock");
    if OpenOptions::new().write(true).create_new(true).open(&mig_lock).is_err() {
        return;
    }

    if let Ok(raw) = fs::read_to_string(&legacy_path) {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            for (key, folder) in [("notes", "notes"), ("note_links", "links"), ("graphs", "graphs")] {
                if let Some(arr) = parsed.get(key).and_then(|v| v.as_array()) {
                    let target_dir = data_dir.join(folder);
                    let _ = fs::create_dir_all(&target_dir);
                    for (idx, item) in arr.iter().enumerate() {
                        let id_str = item
                            .get("id")
                            .map(|v| {
                                if let Some(s) = v.as_str() {
                                    s.to_string()
                                } else {
                                    v.to_string()
                                }
                            })
                            .unwrap_or_else(|| format!("mig_{}", idx + 1));

                        if let Ok(clean) = sanitize_id(&id_str) {
                            let dest = target_dir.join(format!("{}.json", clean));
                            if !dest.exists() {
                                if let Ok(bytes) = serde_json::to_vec_pretty(item) {
                                    let _ = atomic_write(&dest, &bytes, client_id);
                                }
                            }
                        }
                    }
                }
            }
            let backup_path = data_dir.join("db.json.bak");
            let _ = fs::rename(&legacy_path, &backup_path);
        }
    }

    let _ = fs::remove_file(&mig_lock);
}

fn read_json_dir(dir: &Path) -> Vec<Value> {
    let mut items = Vec::new();
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return items,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with('.') || !name.ends_with(".json") {
            continue;
        }
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                items.push(val);
            }
        }
    }
    items
}

fn read_lock_file(path: &Path) -> Option<LockInfo> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<LockInfo>(&raw).ok()
}

fn release_lock_internal(data_dir: &Path, note_id: &str, client_id: &str) {
    if let Ok(clean) = sanitize_id(note_id) {
        let lock_path = data_dir.join("locks").join(format!("{}.lock", clean));
        if let Some(existing) = read_lock_file(&lock_path) {
            if existing.client_id == client_id {
                let _ = fs::remove_file(&lock_path);
            }
        }
    }
}

fn is_locked_by_other(data_dir: &Path, note_id: &str, client_id: &str) -> Option<String> {
    let clean = sanitize_id(note_id).ok()?;
    let lock_path = data_dir.join("locks").join(format!("{}.lock", clean));
    let existing = read_lock_file(&lock_path)?;
    if existing.client_id == client_id {
        return None;
    }
    if now_secs().saturating_sub(existing.updated_at) <= LOCK_TTL_SECS {
        return Some(existing.user);
    }
    None
}

fn resolve_attachment_path(data_dir: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let files_dir = data_dir.join("files");
    let mut clean = PathBuf::new();
    for comp in Path::new(rel_path).components() {
        if let Component::Normal(part) = comp {
            clean.push(part);
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Некорректный путь файла".to_string());
    }
    Ok(files_dir.join(clean))
}

#[tauri::command]
fn get_client_info(state: State<'_, AppState>) -> ClientInfo {
    ClientInfo {
        client_id: state.client_id.clone(),
        user_label: state.user_label.clone(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
    }
}

#[tauri::command]
fn open_data_folder(state: State<'_, AppState>) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&state.data_dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn load_all_state(state: State<'_, AppState>) -> Result<FullState, String> {
    migrate_legacy_db(&state.data_dir, &state.client_id);

    let notes = read_json_dir(&state.data_dir.join("notes"));
    let note_links = read_json_dir(&state.data_dir.join("links"));
    let graphs = read_json_dir(&state.data_dir.join("graphs"));

    let mut locks = Vec::new();
    let now = now_secs();
    if let Ok(entries) = fs::read_dir(state.data_dir.join("locks")) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with('.') || !name.ends_with(".lock") {
                continue;
            }
            if let Some(lk) = read_lock_file(&path) {
                let age = now.saturating_sub(lk.updated_at);
                if age <= LOCK_TTL_SECS {
                    locks.push(lk);
                } else if age > LOCK_TTL_SECS * 2 {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }

    Ok(FullState {
        notes,
        note_links,
        graphs,
        locks,
    })
}

#[tauri::command]
fn acquire_lock(note_id: String, state: State<'_, AppState>) -> Result<LockResponse, String> {
    let clean = sanitize_id(&note_id)?;
    let locks_dir = state.data_dir.join("locks");
    if !locks_dir.exists() {
        fs::create_dir_all(&locks_dir).map_err(|e| e.to_string())?;
    }

    // Снимаем предыдущую блокировку, если открывали другую заметку
    if let Ok(mut held) = state.held_lock_note_id.lock() {
        if let Some(prev) = held.as_ref() {
            if prev != &clean {
                release_lock_internal(&state.data_dir, prev, &state.client_id);
                *held = None;
            }
        }
    }

    let lock_path = locks_dir.join(format!("{}.lock", clean));
    let my_lock = LockInfo {
        note_id: clean.clone(),
        user: state.user_label.clone(),
        client_id: state.client_id.clone(),
        updated_at: now_secs(),
    };
    let my_bytes = serde_json::to_vec(&my_lock).map_err(|e| e.to_string())?;

    for _ in 0..2 {
        match OpenOptions::new().write(true).create_new(true).open(&lock_path) {
            Ok(mut file) => {
                file.write_all(&my_bytes).map_err(|e| e.to_string())?;
                if let Ok(mut held) = state.held_lock_note_id.lock() {
                    *held = Some(clean);
                }
                return Ok(LockResponse {
                    acquired: true,
                    owner_user: state.user_label.clone(),
                    owner_client_id: state.client_id.clone(),
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                if let Some(existing) = read_lock_file(&lock_path) {
                    if existing.client_id == state.client_id {
                        let _ = atomic_write(&lock_path, &my_bytes, &state.client_id);
                        if let Ok(mut held) = state.held_lock_note_id.lock() {
                            *held = Some(clean);
                        }
                        return Ok(LockResponse {
                            acquired: true,
                            owner_user: state.user_label.clone(),
                            owner_client_id: state.client_id.clone(),
                        });
                    }
                    if now_secs().saturating_sub(existing.updated_at) > LOCK_TTL_SECS {
                        let _ = fs::remove_file(&lock_path);
                        continue;
                    }
                    return Ok(LockResponse {
                        acquired: false,
                        owner_user: existing.user,
                        owner_client_id: existing.client_id,
                    });
                } else {
                    // Файл пустой или повреждён — пробуем пересоздать, если он старше 3 сек
                    if let Ok(meta) = fs::metadata(&lock_path) {
                        if let Ok(modified) = meta.modified() {
                            if SystemTime::now()
                                .duration_since(modified)
                                .unwrap_or_default()
                                .as_secs()
                                > 3
                            {
                                let _ = fs::remove_file(&lock_path);
                                continue;
                            }
                        }
                    }
                    return Ok(LockResponse {
                        acquired: false,
                        owner_user: "другой пользователь".to_string(),
                        owner_client_id: String::new(),
                    });
                }
            }
            Err(e) => return Err(e.to_string()),
        }
    }

    Ok(LockResponse {
        acquired: false,
        owner_user: "другой пользователь".to_string(),
        owner_client_id: String::new(),
    })
}

#[tauri::command]
fn heartbeat_lock(note_id: String, state: State<'_, AppState>) -> Result<bool, String> {
    let clean = sanitize_id(&note_id)?;
    let lock_path = state.data_dir.join("locks").join(format!("{}.lock", clean));

    if let Some(existing) = read_lock_file(&lock_path) {
        if existing.client_id == state.client_id {
            let refreshed = LockInfo {
                note_id: clean,
                user: state.user_label.clone(),
                client_id: state.client_id.clone(),
                updated_at: now_secs(),
            };
            let bytes = serde_json::to_vec(&refreshed).map_err(|e| e.to_string())?;
            atomic_write(&lock_path, &bytes, &state.client_id)?;
            return Ok(true);
        }
    }

    if let Ok(mut held) = state.held_lock_note_id.lock() {
        if held.as_deref() == Some(clean.as_str()) {
            *held = None;
        }
    }
    Ok(false)
}

#[tauri::command]
fn release_lock(note_id: String, state: State<'_, AppState>) -> Result<(), String> {
    release_lock_internal(&state.data_dir, &note_id, &state.client_id);
    if let Ok(clean) = sanitize_id(&note_id) {
        if let Ok(mut held) = state.held_lock_note_id.lock() {
            if held.as_deref() == Some(clean.as_str()) {
                *held = None;
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn save_note(note_id: String, json: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&note_id)?;
    if let Some(owner) = is_locked_by_other(&state.data_dir, &clean, &state.client_id) {
        return Err(format!("Заметка заблокирована пользователем {}", owner));
    }
    let path = state.data_dir.join("notes").join(format!("{}.json", clean));
    atomic_write(&path, json.as_bytes(), &state.client_id)
}

#[tauri::command]
fn delete_note(note_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&note_id)?;
    if let Some(owner) = is_locked_by_other(&state.data_dir, &clean, &state.client_id) {
        return Err(format!("Заметка заблокирована пользователем {}", owner));
    }
    let note_path = state.data_dir.join("notes").join(format!("{}.json", clean));
    if note_path.exists() {
        fs::remove_file(&note_path).map_err(|e| e.to_string())?;
    }
    let files_subdir = state.data_dir.join("files").join(&clean);
    if files_subdir.exists() {
        let _ = fs::remove_dir_all(&files_subdir);
    }
    release_lock_internal(&state.data_dir, &clean, &state.client_id);
    if let Ok(mut held) = state.held_lock_note_id.lock() {
        if held.as_deref() == Some(clean.as_str()) {
            *held = None;
        }
    }
    Ok(())
}

#[tauri::command]
fn save_link(link_id: String, json: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&link_id)?;
    let path = state.data_dir.join("links").join(format!("{}.json", clean));
    atomic_write(&path, json.as_bytes(), &state.client_id)
}

#[tauri::command]
fn delete_link(link_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&link_id)?;
    let path = state.data_dir.join("links").join(format!("{}.json", clean));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn save_graph(graph_id: String, json: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&graph_id)?;
    let path = state.data_dir.join("graphs").join(format!("{}.json", clean));
    atomic_write(&path, json.as_bytes(), &state.client_id)
}

#[tauri::command]
fn delete_graph(graph_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_id(&graph_id)?;
    let path = state.data_dir.join("graphs").join(format!("{}.json", clean));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn save_file(
    rel_path: String,
    data_base64: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let full_path = resolve_attachment_path(&state.data_dir, &rel_path)?;
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = STANDARD.decode(&data_base64).map_err(|e| e.to_string())?;
    fs::write(&full_path, bytes).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn read_file_base64(rel_path: String, state: State<'_, AppState>) -> Result<String, String> {
    let full_path = resolve_attachment_path(&state.data_dir, &rel_path)?;
    let bytes = fs::read(&full_path).map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
}

#[tauri::command]
fn delete_file(rel_path: String, state: State<'_, AppState>) -> Result<(), String> {
    let full_path = resolve_attachment_path(&state.data_dir, &rel_path)?;
    if full_path.exists() {
        fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_file(rel_path: String, state: State<'_, AppState>) -> Result<(), String> {
    let full_path = resolve_attachment_path(&state.data_dir, &rel_path)?;
    if !full_path.exists() {
        return Err("Файл не найден на диске".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&full_path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    // Выносим кэш WebView2 в локальный профиль ПК, чтобы несколько пользователей могли запускать один exe из сети
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let wv_dir = PathBuf::from(local_app_data)
                .join("BazaZnaniy")
                .join("WebView2");
            let _ = fs::create_dir_all(&wv_dir);
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &wv_dir);
        }
    }

    let user = std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "User".to_string());
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let user_label = if host.is_empty() {
        user.clone()
    } else {
        format!("{} ({})", user, host)
    };

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let clean_host: String = host
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    let client_id = format!("{}_{}_{}", std::process::id(), nanos % 1_000_000_000, clean_host);

    let data_dir = resolve_data_dir();
    migrate_legacy_db(&data_dir, &client_id);

    let app_state = AppState {
        data_dir,
        client_id,
        user_label,
        held_lock_note_id: Mutex::new(None),
    };

    tauri::Builder::default()
        .manage(app_state)
        .on_window_event(|window, event| {
            if matches!(
                event,
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
            ) {
                let state = window.state::<AppState>();
                let held = state
                    .held_lock_note_id
                    .lock()
                    .ok()
                    .and_then(|mut g| g.take());
                if let Some(note_id) = held {
                    release_lock_internal(&state.data_dir, &note_id, &state.client_id);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_client_info,
            open_data_folder,
            load_all_state,
            acquire_lock,
            heartbeat_lock,
            release_lock,
            save_note,
            delete_note,
            save_link,
            delete_link,
            save_graph,
            delete_graph,
            save_file,
            read_file_base64,
            delete_file,
            open_file
        ])
        .run(tauri::generate_context!())
        .expect("Ошибка запуска приложения");
                  }
