use serde::Serialize;
use std::sync::Mutex;
use sysinfo::{Pid, System};
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskbarApp {
    pid: u32,
    name: String,
    window_titles: Vec<String>,
}

#[cfg(target_os = "windows")]
mod windows {
    use super::{Pid, State, System, TaskbarApp, Mutex};
    use std::collections::BTreeMap;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible, PostMessageW, WM_CLOSE,
    };

    struct VisibleWindow {
        handle: HWND,
        pid: u32,
        title: String,
    }

    unsafe extern "system" fn collect_visible_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if unsafe { IsWindowVisible(hwnd) } == 0 {
            return 1;
        }

        let title_length = unsafe { GetWindowTextLengthW(hwnd) };
        if title_length <= 0 {
            return 1;
        }

        let mut title_buffer = vec![0u16; title_length as usize + 1];
        let copied = unsafe {
            GetWindowTextW(hwnd, title_buffer.as_mut_ptr(), title_buffer.len() as i32)
        };
        if copied <= 0 {
            return 1;
        }
        title_buffer.truncate(copied as usize);

        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        if pid == 0 {
            return 1;
        }

        let windows = unsafe { &mut *(lparam as *mut Vec<VisibleWindow>) };
        windows.push(VisibleWindow {
            handle: hwnd,
            pid,
            title: String::from_utf16_lossy(&title_buffer),
        });
        1
    }

    fn visible_app_windows() -> Result<Vec<VisibleWindow>, String> {
        let mut windows = Vec::new();
        let succeeded = unsafe {
            EnumWindows(
                Some(collect_visible_window),
                &mut windows as *mut Vec<VisibleWindow> as LPARAM,
            )
        };
        if succeeded == 0 {
            return Err("Windows could not enumerate visible application windows.".to_string());
        }
        Ok(windows)
    }

    pub fn get_taskbar_apps(system: State<'_, Mutex<System>>) -> Result<Vec<TaskbarApp>, String> {
        let mut system = system
            .lock()
            .map_err(|error| format!("Failed to lock the system monitor: {error}"))?;
        system.refresh_processes();

        let current_pid = std::process::id();
        let mut apps = BTreeMap::<u32, TaskbarApp>::new();
        for window in visible_app_windows()? {
            if window.pid == current_pid {
                continue;
            }
            let Some(process) = system.process(Pid::from_u32(window.pid)) else {
                continue;
            };

            let app = apps.entry(window.pid).or_insert_with(|| TaskbarApp {
                pid: window.pid,
                name: process.name().to_string(),
                window_titles: Vec::new(),
            });
            if !app.window_titles.contains(&window.title) {
                app.window_titles.push(window.title);
            }
        }
        Ok(apps.into_values().collect())
    }

    pub fn request_graceful_app_close(pid: u32) -> Result<(), String> {
        if pid == std::process::id() {
            return Err("TROJAN cannot close its own taskbar window.".to_string());
        }

        let windows = visible_app_windows()?
            .into_iter()
            .filter(|window| window.pid == pid)
            .collect::<Vec<_>>();
        if windows.is_empty() {
            return Err("That application no longer has a visible window. Refresh the taskbar and try again.".to_string());
        }

        let sent = windows.iter().filter(|window| unsafe {
            PostMessageW(window.handle, WM_CLOSE, 0, 0) != 0
        }).count();
        if sent == 0 {
            return Err("Windows did not accept the close request. The application may already be closing.".to_string());
        }
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod windows {
    use super::{Mutex, State, System, TaskbarApp};

    pub fn get_taskbar_apps(_system: State<'_, Mutex<System>>) -> Result<Vec<TaskbarApp>, String> {
        Err("The taskbar application list is currently supported on Windows only.".to_string())
    }

    pub fn request_graceful_app_close(_pid: u32) -> Result<(), String> {
        Err("Graceful application closing is currently supported on Windows only.".to_string())
    }
}

pub use windows::{get_taskbar_apps, request_graceful_app_close};
