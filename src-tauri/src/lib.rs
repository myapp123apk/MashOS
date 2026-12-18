use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_notification::NotificationExt;

struct DesktopState {
    background_mode: AtomicBool,
}

#[tauri::command]
fn set_background_mode(enabled: bool, state: State<'_, DesktopState>) -> bool {
    state.background_mode.store(enabled, Ordering::Relaxed);
    enabled
}

#[tauri::command]
fn get_background_mode(state: State<'_, DesktopState>) -> bool {
    state.background_mode.load(Ordering::Relaxed)
}

#[tauri::command]
fn send_native_notification(
    app: AppHandle,
    title: String,
    body: String,
    app_id: Option<String>,
) -> Result<(), String> {
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|e| e.to_string())?;

    if let Some(target_app) = app_id {
        let _ = app.emit("mashos://notification-meta", target_app);
    }
    Ok(())
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let autostart = app.autolaunch();
    if enabled {
        autostart.enable().map_err(|e| e.to_string())?;
    } else {
        autostart.disable().map_err(|e| e.to_string())?;
    }
    autostart.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn focus_main_window(app: AppHandle, open_app_id: Option<String>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        if let Some(app_id) = open_app_id {
            let _ = win.emit("mashos://open-app", app_id);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DesktopState {
            background_mode: AtomicBool::new(true),
        })
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .invoke_handler(tauri::generate_handler![
            set_background_mode,
            get_background_mode,
            send_native_notification,
            set_autostart,
            get_autostart,
            focus_main_window
        ])
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Open MashOS", true, None::<&str>)?;
            let lock_item = MenuItem::with_id(app, "lock", "Lock Screen", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit MashOS", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &lock_item, &quit_item])?;

            TrayIconBuilder::with_id("mashos-tray")
                .tooltip("MashOS — Running in Background")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "lock" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                            let _ = win.emit("mashos://tray-action", "lock");
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = window.state::<DesktopState>();
                    if state.background_mode.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running MashOS desktop application");
}
