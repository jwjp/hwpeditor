#[cfg(windows)]
mod drops;
mod reopen;

use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};

use reopen::{OpenDocuments, REOPEN};
use serde::{Deserialize, Serialize};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Manager, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_updater::{Update, UpdaterExt};

const MAX_FILE_BYTES: u64 = 500 * 1024 * 1024;
const MAX_KNOWN: usize = 100;
const READABLE: &[&str] = &[
    "hwp", "hwpx", "hml", "hwt", "hwtx", "pdf", "docx", "xlsx", "xlsm", "xls", "xlsb", "csv", "tsv",
    "md", "markdown", "txt",
];
const WRITABLE: &[&str] = &["hwp", "hwpx"];

/// Files that the user has chosen, now or earlier. The page only sees tokens,
/// so it cannot ask for any other path.
struct Known {
    paths: Mutex<Vec<PathBuf>>,
    store: Mutex<Option<PathBuf>>,
}
struct Startup(Mutex<Option<PathBuf>>);
/// What a window shows. New documents have no path.
#[derive(Serialize, Deserialize)]
struct Shown {
    path: Option<PathBuf>,
    unsaved: bool,
}
struct Unsaved(AtomicBool);
struct ReadyUpdate(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
struct Document {
    token: String,
    name: String,
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|item| extension.eq_ignore_ascii_case(item))
        })
}

/// The same for the same path in every session (FNV-1a).
fn token_of(path: &Path) -> String {
    let hash = path
        .to_string_lossy()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
    format!("{hash:016x}")
}

fn load_known(store: &Path) -> Vec<PathBuf> {
    std::fs::read_to_string(store)
        .ok()
        .and_then(|text| serde_json::from_str::<Vec<PathBuf>>(&text).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|path| has_extension(path, READABLE))
        .take(MAX_KNOWN)
        .collect()
}

/// Every window is a process of its own and all of them write this list, so
/// they take turns, and readers never see half a file.
fn keep_known(store: &Path, path: &Path) -> std::io::Result<()> {
    if let Some(folder) = store.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let turn = std::fs::File::create(store.with_extension("lock"))?;
    turn.lock()?;
    let mut paths = load_known(store);
    paths.retain(|item| item != path);
    paths.insert(0, path.to_path_buf());
    paths.truncate(MAX_KNOWN);
    let draft = store.with_extension("new");
    std::fs::write(&draft, serde_json::to_string(&paths)?)?;
    std::fs::rename(draft, store)
}

impl Known {
    fn store(&self) -> Option<PathBuf> {
        self.store
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    fn add(&self, path: &Path) -> Document {
        let mut paths = self.paths.lock().unwrap_or_else(|error| error.into_inner());
        if !paths.iter().any(|item| item == path) {
            paths.push(path.to_path_buf());
        }
        drop(paths);
        if let Some(store) = self.store() {
            // Without it, the file cannot be opened from the start page next time. It still opens now.
            let _ = keep_known(&store, path);
        }
        Document {
            token: token_of(path),
            name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
        }
    }

    fn get(&self, token: &str) -> Option<PathBuf> {
        let paths = self.paths.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(path) = paths.iter().find(|path| token_of(path) == token) {
            return Some(path.clone());
        }
        drop(paths);
        load_known(&self.store()?)
            .into_iter()
            .find(|path| token_of(path) == token)
    }
}

/// Writes next to the old file first, so that a full disk or a power cut
/// cannot leave half a document.
fn write_safely(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".{}.tmp", std::process::id()));
    let draft = path.with_file_name(name);
    let written = std::fs::File::create(&draft)
        .and_then(|mut file| file.write_all(bytes).and_then(|()| file.sync_all()))
        .and_then(|()| std::fs::rename(&draft, path));
    if written.is_err() {
        let _ = std::fs::remove_file(&draft);
    }
    written
}

fn allowed_link(url: &str) -> bool {
    if url.len() > 2048 || url.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
        return false;
    }
    ["https://", "http://", "mailto:"].iter().any(|scheme| {
        url.strip_prefix(scheme)
            .is_some_and(|rest| !rest.is_empty())
    })
}

#[tauri::command]
fn startup_document(startup: State<'_, Startup>, known: State<'_, Known>) -> Option<Document> {
    let path = startup.0.lock().unwrap_or_else(|error| error.into_inner());
    path.as_deref().map(|path| known.add(path))
}

#[tauri::command(async)]
fn pick_document(label: String, known: State<'_, Known>) -> Option<Document> {
    let path = rfd::FileDialog::new()
        .add_filter(label, READABLE)
        .pick_file()?;
    has_extension(&path, READABLE).then(|| known.add(&path))
}

#[tauri::command(async)]
fn pick_save(name: String, known: State<'_, Known>) -> Option<Document> {
    let extension = WRITABLE
        .iter()
        .find(|item| has_extension(Path::new(&name), &[item]))?;
    let mut path = rfd::FileDialog::new()
        .add_filter(extension.to_uppercase(), &[extension])
        .set_file_name(&name)
        .save_file()?;
    if !has_extension(&path, &[extension]) {
        let mut full = path.into_os_string();
        full.push(format!(".{extension}"));
        path = full.into();
    }
    Some(known.add(&path))
}

#[tauri::command(async)]
fn read_document(token: String, known: State<'_, Known>) -> Result<Response, String> {
    let path = known.get(&token).ok_or("That file was not chosen")?;
    let size = std::fs::metadata(&path)
        .map_err(|error| error.to_string())?
        .len();
    if size > MAX_FILE_BYTES {
        return Err("The file is too large".into());
    }
    let bytes = std::fs::read(&path).map_err(|error| error.to_string())?;
    known.add(&path);
    Ok(Response::new(bytes))
}

/// The document is the body of the request, and the token a header.
#[tauri::command(async)]
fn save_document(request: Request<'_>, known: State<'_, Known>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The document is missing".into());
    };
    let token = request
        .headers()
        .get("token")
        .and_then(|value| value.to_str().ok())
        .ok_or("The file is missing")?;
    let path = known.get(token).ok_or("That file was not chosen")?;
    if bytes.is_empty() || !has_extension(&path, WRITABLE) {
        return Err("This file cannot be written".into());
    }
    write_safely(&path, bytes).map_err(|error| error.to_string())
}

/// The token is that of the file that the document came from, if there is one.
#[tauri::command]
fn show_state(
    window: WebviewWindow,
    title: String,
    unsaved: bool,
    token: Option<String>,
    state: State<'_, Unsaved>,
    known: State<'_, Known>,
    open: State<'_, OpenDocuments<Shown>>,
) {
    state.0.store(unsaved, Ordering::Relaxed);
    let path = token.and_then(|token| known.get(&token));
    let _ = open.set(&Shown { path, unsaved });
    let _ = window.set_title(&title);
}

#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.destroy();
}

#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !allowed_link(&url) {
        return Err("Only web and email links can be opened".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    Err("Opening links is only available in the Windows app".into())
}

/// Downloads a newer version, if there is one. The updater checks its
/// signature before the bytes are returned.
#[tauri::command]
async fn prepare_update(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let updater = app
        .updater_builder()
        .installer_arg(REOPEN)
        .build()
        .map_err(|error| error.to_string())?;
    let Some(update) = updater.check().await.map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|error| error.to_string())?;
    let version = update.version.clone();
    let ready = app.state::<ReadyUpdate>();
    *ready.0.lock().map_err(|error| error.to_string())? = Some((update, bytes));
    Ok(Some(version))
}

/// The installer closes every window without asking. This window has asked
/// already, so only the others can hold work that would be lost. The page has
/// its own words for "unsaved".
#[tauri::command]
fn install_update(
    ready: State<'_, ReadyUpdate>,
    open: State<'_, OpenDocuments<Shown>>,
) -> Result<(), String> {
    if open.list(false).iter().any(|other| other.unsaved) {
        return Err("unsaved".into());
    }
    let ready = ready.0.lock().map_err(|error| error.to_string())?;
    let (update, bytes) = ready.as_ref().ok_or("No update has been downloaded")?;
    // Not being able to open the documents again is no reason to refuse the update.
    let _ = open.keep_for_update();
    // This only returns when the installer could not be started.
    update.install(bytes).map_err(|error| {
        open.forget_update();
        error.to_string()
    })
}

pub fn run() {
    let startup = std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|path| has_extension(path, READABLE))
        .map(|path| std::path::absolute(&path).unwrap_or(path));

    tauri::Builder::default()
        .manage(Known {
            paths: Mutex::new(Vec::new()),
            store: Mutex::new(None),
        })
        .manage(Startup(Mutex::new(startup)))
        .manage(Unsaved(AtomicBool::new(false)))
        .manage(ReadyUpdate(Mutex::new(None)))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let store = app.path().app_config_dir().ok();
            let open = OpenDocuments::<Shown>::new(store.clone());
            let exists = |shown: &Shown| shown.path.as_ref().is_some_and(|path| path.is_file());
            if let Some(shown) = open.after_update(exists) {
                let startup = app.state::<Startup>();
                *startup.0.lock().unwrap_or_else(|error| error.into_inner()) = shown.path;
            }
            app.manage(open);
            *app.state::<Known>()
                .store
                .lock()
                .unwrap_or_else(|error| error.into_inner()) =
                store.map(|folder| folder.join("files.json"));
            // Made here because the configuration has no word for the clipboard,
            // which "Paste" in the menu reads.
            let window = tauri::WebviewWindowBuilder::from_config(
                app.handle(),
                &app.config().app.windows[0],
            )?
            .enable_clipboard_access()
            .build()?;
            #[cfg(windows)]
            drops::listen(&window, |window, path| {
                has_extension(path, READABLE).then(|| window.state::<Known>().add(path))
            })?;
            #[cfg(not(windows))]
            let _ = window;
            Ok(())
        })
        .on_window_event(|window, event| {
            // The page asks about unsaved work and closes the window itself.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Unsaved>().0.load(Ordering::Relaxed) {
                    if let Some(page) = window.get_webview_window(window.label()) {
                        if page.eval("window.hanpenClose?.()").is_ok() {
                            api.prevent_close();
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            startup_document,
            pick_document,
            pick_save,
            read_document,
            save_document,
            show_state,
            close_window,
            open_link,
            prepare_update,
            install_update
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Hanpen");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("hanpen-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn only_documents_are_opened_and_written() {
        for name in ["공문.HWP", "C:\\a\\b.v2.HwpX", "c.pdf", "d.DOCX", "e.md"] {
            assert!(has_extension(Path::new(name), READABLE), "{name}");
        }
        for name in ["a.exe", "hwp", "a.hwp.lnk", "a.", ""] {
            assert!(!has_extension(Path::new(name), READABLE), "{name}");
        }
        for name in ["a.pdf", "a.docx", "a.md", "a.txt"] {
            assert!(!has_extension(Path::new(name), WRITABLE), "{name}");
        }
    }

    #[test]
    fn only_chosen_files_have_a_token_that_works() {
        let folder = folder("known");
        let store = folder.join("files.json");
        let known = |store: &Path| Known {
            paths: Mutex::new(Vec::new()),
            store: Mutex::new(Some(store.to_path_buf())),
        };
        let first = known(&store);
        let path = folder.join("문서.hwp");
        let token = first.add(&path).token;
        assert_eq!(first.get(&token), Some(path.clone()));
        // Also in the next session, but no other file.
        assert_eq!(known(&store).get(&token), Some(path));
        assert_eq!(known(&store).get(&token_of(&folder.join("b.hwp"))), None);
        std::fs::write(&store, "[\"C:\\\\a.exe\"]").unwrap();
        assert_eq!(known(&store).get(&token_of(Path::new("C:\\a.exe"))), None);
        for index in 0..MAX_KNOWN + 5 {
            keep_known(&store, Path::new(&format!("{index}.hwp"))).unwrap();
        }
        assert_eq!(load_known(&store).len(), MAX_KNOWN);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn saving_replaces_the_whole_file_and_leaves_nothing_behind() {
        let folder = folder("save");
        let path = folder.join("문서.hwp");
        write_safely(&path, b"a longer first version").unwrap();
        write_safely(&path, b"second").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"second");
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
        assert!(write_safely(&folder.join("none").join("a.hwp"), b"x").is_err());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn only_web_and_email_links_reach_the_system() {
        for url in ["https://example.com/a?b=1", "mailto:a@example.com"] {
            assert!(allowed_link(url), "{url}");
        }
        for url in [
            "file:///C:/Windows/System32/calc.exe",
            "C:\\Windows\\System32\\calc.exe",
            "javascript:alert(1)",
            "ms-settings:",
            "https://",
            "https://example.com/\r\nnext",
            "",
        ] {
            assert!(!allowed_link(url), "{url}");
        }
    }
}
