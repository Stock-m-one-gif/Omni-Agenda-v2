use tauri::Manager;
#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    WindowEvent,
};

#[cfg(desktop)]
fn afficher(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    {
        builder = builder
            .setup(|app| {
                let ouvrir = MenuItem::with_id(app, "ouvrir", "Ouvrir Omni Agenda", true, None::<&str>)?;
                let quitter = MenuItem::with_id(app, "quitter", "Quitter", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&ouvrir, &quitter])?;

                TrayIconBuilder::with_id("principal")
                    .icon(app.default_window_icon().unwrap().clone())
                    .tooltip("Omni Agenda")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "ouvrir" => afficher(app),
                        "quitter" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::DoubleClick { .. } = event {
                            afficher(tray.app_handle());
                        }
                    })
                    .build(app)?;

                Ok(())
            })
            .on_window_event(|window, event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            });
    }

    builder
        .run(tauri::generate_context!())
        .expect("erreur au demarrage de l'application");
}
