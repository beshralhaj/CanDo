//! CanDo desktop shell: the web build of the app in a native window, plus OS-keychain storage for secrets.

const SERVICE: &str = "app.cando.desktop";

fn entry(key: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> Result<(), String> {
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// The app is served from http://localhost on a fixed port. WebKit (macOS, Linux) only provides SharedArrayBuffer,
/// which SQLite needs, on a real http(s) origin, not on tauri://. The port never changes, because the origin is
/// where the app's database lives: a different port would look like a fresh install.
const PORT: u16 = 47821;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_localhost::Builder::new(PORT)
                .on_request(|_request, response| {
                    response.add_header("Cross-Origin-Opener-Policy", "same-origin");
                    response.add_header("Cross-Origin-Embedder-Policy", "require-corp");
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![secret_get, secret_set, secret_delete])
        .setup(|app| {
            let url = format!("http://localhost:{PORT}").parse().expect("valid localhost URL");
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                .title("CanDo")
                .inner_size(1180.0, 800.0)
                .min_inner_size(380.0, 560.0)
                .center()
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running CanDo");
}
