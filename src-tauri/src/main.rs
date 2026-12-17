use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf, process::Command, sync::Mutex};
use tauri::{
  http,
  menu::{Menu, PredefinedMenuItem, Submenu},
  AppHandle, Manager, RunEvent, State, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;

const BASE: &str = "https://gdncomm.atlassian.net";
#[derive(Clone, Serialize, Deserialize)]
struct Creds {
  email: String,
  token: String,
}

struct AppState {
  client: reqwest::Client,
  creds: Mutex<Option<Creds>>,
}

// Email and token in one file that only the user's account can read (0600).
// Keychain would be safer, but unsigned builds trigger its password prompt after every rebuild.
fn creds_file(app: &AppHandle) -> PathBuf {
  app.path().app_config_dir().expect("no config dir").join("credentials.json")
}

fn load_creds(app: &AppHandle) -> Option<Creds> {
  serde_json::from_str(&fs::read_to_string(creds_file(app)).ok()?).ok()
}

fn save_creds(app: &AppHandle, creds: &Creds) -> Result<(), String> {
  let file = creds_file(app);
  fs::create_dir_all(file.parent().unwrap()).map_err(|e| e.to_string())?;
  let _ = fs::remove_file(&file); // so the mode below applies even if an older file exists
  fs::OpenOptions::new()
    .write(true)
    .create_new(true)
    .mode(0o600)
    .open(&file)
    .and_then(|mut f| f.write_all(serde_json::to_string(creds).unwrap().as_bytes()))
    .map_err(|e| e.to_string())
}

fn current_creds(state: &AppState) -> Result<Creds, String> {
  state.creds.lock().unwrap().clone().ok_or_else(|| "not_logged_in".to_string())
}

// Turns Jira's {"errorMessages": [...], "errors": {...}} into one readable line.
fn error_text(status: reqwest::StatusCode, body: &str) -> String {
  if status == reqwest::StatusCode::UNAUTHORIZED {
    return "unauthorized".into();
  }
  let mut parts: Vec<String> = vec![];
  if let Ok(v) = serde_json::from_str::<Value>(body) {
    if let Some(msgs) = v["errorMessages"].as_array() {
      parts.extend(msgs.iter().filter_map(|m| m.as_str().map(String::from)));
    }
    if let Some(errs) = v["errors"].as_object() {
      parts.extend(errs.iter().map(|(k, m)| format!("{k}: {}", m.as_str().unwrap_or(""))));
    }
  }
  if parts.is_empty() {
    format!("HTTP {status}")
  } else {
    format!("HTTP {status}: {}", parts.join("; "))
  }
}

// Checked on the parsed URL: the parser also resolves encoded dots (%2e%2e), which would
// climb out of /rest/ past a check on the raw text.
fn rest_url(path: &str) -> Result<reqwest::Url, String> {
  let url = reqwest::Url::parse(&format!("{BASE}{path}")).map_err(|e| e.to_string())?;
  if url.origin().ascii_serialization() != BASE || !url.path().starts_with("/rest/") {
    return Err(format!("blocked path: {path}"));
  }
  Ok(url)
}

// Images and icons can live anywhere on the Jira site, so only the site itself is checked.
fn asset_url(path: &str) -> Result<reqwest::Url, String> {
  let url = reqwest::Url::parse(&format!("{BASE}{path}")).map_err(|e| e.to_string())?;
  if !path.starts_with('/') || url.origin().ascii_serialization() != BASE {
    return Err(format!("blocked path: {path}"));
  }
  Ok(url)
}

// The window may only show the app's own pages (tauri://localhost when installed, the Vite dev
// server in `tauri dev`). Links out go through open_external, never through navigation.
fn app_page(url: &tauri::Url) -> bool {
  let local = matches!(url.host_str(), Some("localhost" | "tauri.localhost"));
  local && matches!(url.scheme(), "tauri" | "http" | "https")
}

async fn call(
  client: &reqwest::Client,
  creds: &Creds,
  method: reqwest::Method,
  path: &str,
  body: Option<Value>,
) -> Result<Value, String> {
  let url = rest_url(path)?;
  // Only what the app uses: no DELETE, so nothing can remove issues or comments.
  if ![reqwest::Method::GET, reqwest::Method::POST, reqwest::Method::PUT].contains(&method) {
    return Err(format!("blocked method: {method}"));
  }
  let mut req = client
    .request(method, url)
    .basic_auth(&creds.email, Some(&creds.token))
    .header("Accept", "application/json");
  if let Some(b) = body {
    req = req.json(&b);
  }
  let res = req.send().await.map_err(|e| e.to_string())?;
  let status = res.status();
  let text = res.text().await.map_err(|e| e.to_string())?;
  if !status.is_success() {
    return Err(error_text(status, &text));
  }
  if text.is_empty() {
    return Ok(Value::Null);
  }
  // Some endpoints (mypreferences) answer with plain text instead of JSON.
  Ok(serde_json::from_str(&text).unwrap_or(Value::String(text)))
}

#[tauri::command]
async fn jira(
  state: State<'_, AppState>,
  method: String,
  path: String,
  body: Option<Value>,
) -> Result<Value, String> {
  let creds = current_creds(&state)?;
  let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
  call(&state.client, &creds, method, &path, body).await
}

#[tauri::command]
fn auth_email(state: State<'_, AppState>) -> Option<String> {
  state.creds.lock().unwrap().as_ref().map(|c| c.email.clone())
}

#[tauri::command]
async fn login(
  app: AppHandle,
  state: State<'_, AppState>,
  email: String,
  token: String,
) -> Result<Value, String> {
  let creds = Creds { email: email.trim().into(), token: token.trim().into() };
  let me = call(&state.client, &creds, reqwest::Method::GET, "/rest/api/3/myself", None).await?;
  save_creds(&app, &creds)?;
  let _ = fs::remove_file(creds_file(&app).with_file_name("email")); // left by the Keychain version
  *state.creds.lock().unwrap() = Some(creds);
  Ok(me)
}

// in_chrome skips the default browser, so Finicky can't route the link back to this app.
#[tauri::command]
fn open_external(url: String, in_chrome: bool) -> Result<(), String> {
  if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
    return Err(format!("blocked url: {url}"));
  }
  let mut cmd = Command::new("open");
  if in_chrome {
    // ponytail: Chrome is hardcoded, make it a setting if another browser is ever needed
    cmd.args(["-a", "Google Chrome"]);
  }
  cmd.arg(&url).spawn().map_err(|e| e.to_string())?;
  Ok(())
}

// Serves jira://localhost/<path> from Jira with the user's login, so images and
// attachments in issue content load without a browser session.
async fn fetch_asset(app: &AppHandle, path: &str) -> http::Response<Vec<u8>> {
  let state = app.state::<AppState>();
  // Every answer is inert: no scripts, no guessing the type, so a jira:// HTML page can't run
  // (it could read Jira with the login).
  let builder = |status: u16| {
    http::Response::builder()
      .status(status)
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'")
  };
  let fail = |status: u16, msg: String| builder(status).body(msg.into_bytes()).unwrap();
  let Ok(creds) = current_creds(&state) else {
    return fail(401, "not logged in".into());
  };
  let Ok(url) = asset_url(path) else {
    return fail(400, "bad path".into());
  };
  let res = state
    .client
    .get(url)
    .basic_auth(&creds.email, Some(&creds.token))
    .send()
    .await;
  match res {
    Ok(res) => {
      let status = res.status().as_u16();
      let ct = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
      match res.bytes().await {
        Ok(bytes) => {
          let mut res = builder(status).header("Content-Type", ct);
          // Only good answers are kept for a day, so a failed image loads again next time.
          if (200..300).contains(&status) {
            res = res.header("Cache-Control", "max-age=86400");
          }
          res.body(bytes.to_vec()).unwrap()
        }
        Err(e) => fail(502, e.to_string()),
      }
    }
    Err(e) => fail(502, e.to_string()),
  }
}

fn show_main(app: &AppHandle) {
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
  }
}

fn main() {
  let app = tauri::Builder::default()
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri::plugin::Builder::<tauri::Wry>::new("stay-in-app").on_navigation(|_, url| app_page(url)).build())
    .menu(|app| {
      let sep = || PredefinedMenuItem::separator(app);
      // No "Close Window" item: ⌘W is left to the page, where it closes a tab.
      let app_menu = Submenu::with_items(
        app,
        "bjir",
        true,
        &[
          &PredefinedMenuItem::about(app, None, None)?,
          &sep()?,
          &PredefinedMenuItem::hide(app, None)?,
          &PredefinedMenuItem::hide_others(app, None)?,
          &sep()?,
          &PredefinedMenuItem::quit(app, None)?,
        ],
      )?;
      let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
          &PredefinedMenuItem::undo(app, None)?,
          &PredefinedMenuItem::redo(app, None)?,
          &sep()?,
          &PredefinedMenuItem::cut(app, None)?,
          &PredefinedMenuItem::copy(app, None)?,
          &PredefinedMenuItem::paste(app, None)?,
          &PredefinedMenuItem::select_all(app, None)?,
        ],
      )?;
      let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
          &PredefinedMenuItem::minimize(app, None)?,
          &PredefinedMenuItem::fullscreen(app, None)?,
        ],
      )?;
      Menu::with_items(app, &[&app_menu, &edit, &window])
    })
    .register_asynchronous_uri_scheme_protocol("jira", |ctx, request, responder| {
      let app = ctx.app_handle().clone();
      let path = request.uri().path_and_query().map(|p| p.as_str().to_string());
      tauri::async_runtime::spawn(async move {
        responder.respond(fetch_asset(&app, &path.unwrap_or_default()).await);
      });
    })
    .setup(|app| {
      let handle = app.handle().clone();
      app.manage(AppState {
        client: reqwest::Client::builder()
          .timeout(std::time::Duration::from_secs(30))
          .build()
          .expect("http client"),
        creds: Mutex::new(load_creds(&handle)),
      });
      let h = handle.clone();
      app.deep_link().on_open_url(move |_| show_main(&h));
      Ok(())
    })
    // Closing the window only hides it, so links open instantly instead of cold-starting.
    .on_window_event(|window, event| {
      if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
      }
    })
    .invoke_handler(tauri::generate_handler![jira, auth_email, login, open_external])
    .build(tauri::generate_context!())
    .expect("error while building app");

  app.run(|app, event| {
    if let RunEvent::Reopen { .. } = event {
      show_main(app);
    }
  });
}

#[cfg(test)]
mod tests {
  use super::{app_page, asset_url, rest_url};

  #[test]
  fn asset_url_stays_on_jira() {
    assert!(asset_url("/secure/viewavatar?size=small&avatarId=1").is_ok());
    for bad in ["evil.com/x", "@evil.com/x", ""] {
      assert!(asset_url(bad).is_err(), "{bad}");
    }
  }

  #[test]
  fn app_page_only_allows_the_app() {
    for ok in ["tauri://localhost/", "http://localhost:1420/", "http://tauri.localhost/x"] {
      assert!(app_page(&ok.parse().unwrap()), "{ok}");
    }
    for bad in ["jira://localhost/secure/a.html", "https://evil.com/", "https://gdncomm.atlassian.net/", "data:text/html,x"] {
      assert!(!app_page(&bad.parse().unwrap()), "{bad}");
    }
  }

  #[test]
  fn rest_url_stays_under_rest() {
    assert!(rest_url("/rest/api/3/myself").is_ok());
    assert!(rest_url("/rest/api/3/issue/ULP-1?fields=a,b").is_ok());
    for bad in ["/rest/../secure", "/rest/%2e%2e/secure", "/rest/.%2E/x", "/secure/x", "evil.com/rest/", "@evil.com/rest/"] {
      assert!(rest_url(bad).is_err(), "{bad}");
    }
  }
}
