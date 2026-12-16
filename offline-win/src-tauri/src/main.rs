#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

fn resolve_data_dir() -> Result<PathBuf, String> {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let portable = exe_dir.join("data");
            if fs::create_dir_all(&portable).is_ok() {
                let probe = portable.join(".write_test");
                if fs::write(&probe, b"ok").is_ok() {
                    let _ = fs::remove_file(&probe);
                    let _ = fs::create_dir_all(portable.join("files"));
                    return Ok(portable);
                }
            }
        }
    }

    let base = std::env::var("LOCALAPPDATA")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());

    let fallback = base.join("BazaZnaniy").join("data");
    fs::create_dir_all(fallback.join("files")).map_err(|e| e.to_string())?;
    Ok(fallback)
}

fn resolve_attachment_path(rel_path: &str) -> Result<PathBuf, String> {
    let files_dir = resolve_data_dir()?.join("files");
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
fn get_data_dir_path() -> Result<String, String> {
    Ok(resolve_data_dir()?.to_string_lossy().to_string())
}

#[tauri::command]
fn open_data_folder() -> Result<(), String> {
    let dir = resolve_data_dir()?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn load_db() -> Result<String, String> {
    let db_path = resolve_data_dir()?.join("db.json");
    if !db_path.exists() {
        return Ok(r#"{"notes":[],"note_links":[],"graphs":[]}"#.to_string());
    }
    fs::read_to_string(&db_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_db(json: String) -> Result<(), String> {
    let dir = resolve_data_dir()?;
    let db_path = dir.join("db.json");
    let tmp_path = dir.join("db.json.tmp");
    fs::write(&tmp_path, json.as_bytes()).map_err(|e| e.to_string())?;
    if fs::rename(&tmp_path, &db_path).is_err() {
        fs::write(&db_path, json.as_bytes()).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&tmp_path);
    }
    Ok(())
}

#[tauri::command]
fn save_file(rel_path: String, data_base64: String) -> Result<(), String> {
    let full_path = resolve_attachment_path(&rel_path)?;
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = STANDARD.decode(&data_base64).map_err(|e| e.to_string())?;
    fs::write(&full_path, bytes).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn read_file_base64(rel_path: String) -> Result<String, String> {
    let full_path = resolve_attachment_path(&rel_path)?;
    let bytes = fs::read(&full_path).map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
}

#[tauri::command]
fn delete_file(rel_path: String) -> Result<(), String> {
    let full_path = resolve_attachment_path(&rel_path)?;
    if full_path.exists() {
        fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_file(rel_path: String) -> Result<(), String> {
    let full_path = resolve_attachment_path(&rel_path)?;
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
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_data_dir_path,
            open_data_folder,
            load_db,
            save_db,
            save_file,
            read_file_base64,
            delete_file,
            open_file
        ])
        .run(tauri::generate_context!())
        .expect("Ошибка запуска приложения");
}
