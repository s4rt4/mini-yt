#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};

static GHOST_ENABLED: AtomicBool = AtomicBool::new(false);
static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);

// ~43% terlihat saat ghost aktif dan kursor di luar window
const GHOST_ALPHA: u8 = 110;

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetWindowLongW, GetWindowRect, SetLayeredWindowAttributes, SetWindowLongW,
        GWL_EXSTYLE, LWA_ALPHA, WMSZ_BOTTOM, WMSZ_LEFT, WMSZ_RIGHT, WMSZ_TOP, WMSZ_TOPLEFT,
        WMSZ_TOPRIGHT, WM_SIZING, WS_EX_LAYERED,
    };

    // DWMWA_WINDOW_CORNER_PREFERENCE / DWMWCP_ROUND belum ada di windows-sys Dwm consts lama
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;

    fn hwnd() -> HWND {
        MAIN_HWND.load(Ordering::Relaxed) as HWND
    }

    pub fn init(raw: isize) {
        MAIN_HWND.store(raw, Ordering::Relaxed);
        unsafe {
            // sudut membulat (Windows 11; no-op di Windows 10)
            DwmSetWindowAttribute(
                hwnd(),
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &DWMWCP_ROUND as *const u32 as _,
                std::mem::size_of::<u32>() as u32,
            );
            // jadikan layered window sekali di awal agar alpha bisa diatur kapan saja
            let ex = GetWindowLongW(hwnd(), GWL_EXSTYLE);
            SetWindowLongW(hwnd(), GWL_EXSTYLE, ex | WS_EX_LAYERED as i32);
            SetLayeredWindowAttributes(hwnd(), 0, 255, LWA_ALPHA);
            // subclass untuk mengunci rasio 16:9 saat resize
            SetWindowSubclass(hwnd(), Some(subclass_proc), 1, 0);
        }
        std::thread::spawn(watch_cursor);
    }

    // WM_SIZING: koreksi rect yang sedang di-drag supaya rasio selalu 16:9,
    // dengan sisi yang tidak di-drag sebagai jangkar
    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if msg == WM_SIZING && lparam != 0 {
            let rc = &mut *(lparam as *mut RECT);
            let w = rc.right - rc.left;
            let h = rc.bottom - rc.top;
            match wparam as u32 {
                WMSZ_LEFT | WMSZ_RIGHT => rc.bottom = rc.top + w * 9 / 16,
                WMSZ_TOP | WMSZ_BOTTOM => rc.right = rc.left + h * 16 / 9,
                WMSZ_TOPLEFT | WMSZ_TOPRIGHT => rc.top = rc.bottom - w * 9 / 16,
                _ => rc.bottom = rc.top + w * 9 / 16,
            }
            return 1;
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    fn set_alpha(alpha: u8) {
        unsafe {
            SetLayeredWindowAttributes(hwnd(), 0, alpha, LWA_ALPHA);
        }
    }

    fn cursor_inside() -> bool {
        unsafe {
            let mut pt = POINT { x: 0, y: 0 };
            let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetCursorPos(&mut pt) == 0 || GetWindowRect(hwnd(), &mut rc) == 0 {
                // kalau gagal baca posisi, amannya tetap solid
                return true;
            }
            pt.x >= rc.left && pt.x < rc.right && pt.y >= rc.top && pt.y < rc.bottom
        }
    }

    // event hover dari JS tidak dipakai karena iframe YouTube menelan mouse event;
    // polling posisi kursor global jauh lebih andal untuk kasus ini
    fn watch_cursor() {
        let mut current: u8 = 255;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(120));
            let target = if !GHOST_ENABLED.load(Ordering::Relaxed) || cursor_inside() {
                255
            } else {
                GHOST_ALPHA
            };
            // fade singkat supaya transisinya tidak menyentak
            while current != target {
                current = if target > current {
                    target.min(current.saturating_add(30))
                } else {
                    target.max(current.saturating_sub(30))
                };
                set_alpha(current);
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
        }
    }
}

#[tauri::command]
fn set_ghost(enabled: bool) {
    GHOST_ENABLED.store(enabled, Ordering::Relaxed);
}

fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn toggle_main(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        // window minimized tetap "visible" — perlakukan sebagai tersembunyi
        if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show_main(app);
        }
    }
}

fn build_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    let show = MenuItem::with_id(app, "show", "Tampilkan", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().expect("icon aplikasi ada").clone())
        .tooltip("MiniYT — klik untuk tampilkan")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    // izinkan autoplay video tanpa gesture di WebView2
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--autoplay-policy=no-user-gesture-required",
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            // VISIBLE dikecualikan: kalau keluar saat tersembunyi di tray,
            // start berikutnya window harus tetap muncul
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        & !tauri_plugin_window_state::StateFlags::VISIBLE,
                )
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcuts(["ctrl+shift+y"])
                .expect("shortcut valid")
                .with_handler(|app, _shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        toggle_main(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![set_ghost])
        .on_window_event(|window, event| {
            // close (tombol X / Alt+F4) menyembunyikan ke tray, keluar lewat menu tray
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            build_tray(app.handle())?;
            #[cfg(windows)]
            {
                use tauri::Manager;
                let window = app.get_webview_window("main").expect("main window ada");
                win::init(window.hwnd()?.0 as isize);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
