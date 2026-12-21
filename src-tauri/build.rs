fn main() {
    // Declaring the app's own commands generates allow-* permissions for them, so the capability file can grant
    // them to the main window (which loads from localhost and is therefore checked like remote content).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["secret_get", "secret_set", "secret_delete"])),
    )
    .expect("failed to run the Tauri build script");
}
