use futures_util::StreamExt;
use serde::Deserialize;
use serde::Serialize;
use sqlx::any::{AnyPoolOptions, AnyRow};
use sqlx::{Any, Column, Row, TypeInfo, ValueRef};
use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use sysinfo::{Disks, Networks, System};
use tauri::{AppHandle, Manager, State};

#[cfg(target_os = "windows")]
mod credentials;
mod taskbar;
#[cfg(not(target_os = "windows"))]
mod credentials {
    pub fn store_api_key(_: &str, _: &str) -> Result<(), String> {
        Err("Secure AI API key storage is currently available only on Windows.".to_string())
    }

    pub fn read_api_key(_: &str) -> Result<Option<String>, String> {
        Err("Secure AI API key storage is currently available only on Windows.".to_string())
    }

    pub fn delete_api_key(_: &str) -> Result<(), String> {
        Err("Secure AI API key storage is currently available only on Windows.".to_string())
    }
}

const MAX_PROJECT_FILES: usize = 50;
const MAX_PROJECT_FILE_BYTES: usize = 256 * 1024;
const MAX_PROJECT_BYTES: usize = 2 * 1024 * 1024;
const MAX_SCRIPT_MODULES: usize = 50;
const MAX_SCRIPT_BYTES: usize = 128 * 1024;
const MAX_COMMAND_OUTPUT_BYTES: usize = 128 * 1024;
const MAX_TERMINAL_COMMAND_BYTES: usize = 8 * 1024;
const MAX_GIT_STAGE_FILES: usize = 100;
const MAX_GIT_STAGE_PATH_BYTES: usize = 16 * 1024;
const MAX_DATABASE_CONNECTION_STRING_BYTES: usize = 4096;
const MAX_DATABASE_QUERY_BYTES: usize = 64 * 1024;
const MAX_DATABASE_RESULT_ROWS: usize = 500;
const MAX_DATABASE_RESULT_COLUMNS: usize = 100;
const MAX_DATABASE_RESULT_BYTES: usize = 1024 * 1024;
const COMMAND_TIMEOUT: Duration = Duration::from_secs(30);
const GIT_COMMAND_TIMEOUT: Duration = Duration::from_secs(10);
const GIT_WRITE_TIMEOUT: Duration = Duration::from_secs(60);
const DATABASE_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const DATABASE_QUERY_TIMEOUT: Duration = Duration::from_secs(20);
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(target_os = "windows")]
const CREATE_NEW_CONSOLE: u32 = 0x00000010;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalSystemHealth {
    host_name: String,
    os_name: String,
    cpu_usage_percent: f32,
    memory_used_bytes: u64,
    memory_total_bytes: u64,
    disk_used_bytes: u64,
    disk_total_bytes: u64,
    process_count: usize,
    uptime_seconds: u64,
    sampled_at_unix_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitChangedFile {
    path: String,
    status: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitCommit {
    hash: String,
    short_hash: String,
    subject: String,
    author: String,
    committed_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitRepositorySnapshot {
    root: String,
    branch: String,
    ahead: u32,
    behind: u32,
    files: Vec<GitChangedFile>,
    commits: Vec<GitCommit>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DatabaseTable {
    schema: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DatabaseQueryResult {
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KaliEnvironment {
    wsl_available: bool,
    distributions: Vec<String>,
    kali_distribution: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TorBrowserStatus {
    installed: bool,
    executable: Option<String>,
}

#[derive(Clone, Copy)]
enum DatabaseEngine {
    Postgres,
    MySql,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalProcess {
    pid: u32,
    name: String,
    executable: Option<String>,
    cpu_usage_percent: f32,
    memory_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NetworkInterface {
    name: String,
    received_bytes: u64,
    transmitted_bytes: u64,
    total_received_bytes: u64,
    total_transmitted_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalModelFile {
    name: String,
    size_bytes: u64,
    runtime_model_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeneratedProjectFile {
    path: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveProjectRequest {
    id: String,
    name: String,
    files: Vec<GeneratedProjectFile>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedProject {
    id: String,
    name: String,
    path: String,
    file_count: usize,
    created_at_unix_ms: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScriptModule {
    id: String,
    name: String,
    language: String,
    source: String,
    updated_at_unix_ms: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveScriptModuleRequest {
    id: String,
    name: String,
    language: String,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandResult {
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    timed_out: bool,
    output_truncated: bool,
}

#[tauri::command]
fn get_local_system_health(system: State<'_, Mutex<System>>) -> Result<LocalSystemHealth, String> {
    let mut system = system
        .lock()
        .map_err(|error| format!("Failed to lock system monitor: {error}"))?;

    system.refresh_cpu();
    system.refresh_memory();
    system.refresh_processes();
    let disks = Disks::new_with_refreshed_list();
    let (disk_total_bytes, disk_available_bytes) =
        disks
            .list()
            .iter()
            .fold((0_u64, 0_u64), |(total, available), disk| {
                (
                    total.saturating_add(disk.total_space()),
                    available.saturating_add(disk.available_space()),
                )
            });

    let sampled_at_unix_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| format!("System clock is before UNIX epoch: {error}"))?
        .as_millis() as u64;

    Ok(LocalSystemHealth {
        host_name: System::host_name().unwrap_or_else(|| "Unknown host".to_string()),
        os_name: System::name().unwrap_or_else(|| "Unknown OS".to_string()),
        cpu_usage_percent: system.global_cpu_info().cpu_usage(),
        memory_used_bytes: system.used_memory(),
        memory_total_bytes: system.total_memory(),
        disk_used_bytes: disk_total_bytes.saturating_sub(disk_available_bytes),
        disk_total_bytes,
        process_count: system.processes().len(),
        uptime_seconds: System::uptime(),
        sampled_at_unix_ms,
    })
}

#[tauri::command]
async fn inspect_git_repository(path: String) -> Result<GitRepositorySnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_git_repository_sync(&path))
        .await
        .map_err(|error| format!("The Git inspection task failed: {error}"))?
}

#[tauri::command]
async fn read_git_file_diff(path: String, file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_git_file_diff_sync(&path, &file_path))
        .await
        .map_err(|error| format!("The Git diff task failed: {error}"))?
}

#[tauri::command]
async fn stage_git_files(path: String, files: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || stage_git_files_sync(&path, &files))
        .await
        .map_err(|error| format!("The Git staging task failed: {error}"))?
}

#[tauri::command]
async fn commit_git_changes(path: String, message: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || commit_git_changes_sync(&path, &message))
        .await
        .map_err(|error| format!("The Git commit task failed: {error}"))?
}

#[tauri::command]
async fn push_git_changes(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || push_git_changes_sync(&path))
        .await
        .map_err(|error| format!("The Git push task failed: {error}"))?
}

#[tauri::command]
async fn connect_database(
    engine: String,
    connection_string: String,
) -> Result<Vec<DatabaseTable>, String> {
    let engine = DatabaseEngine::parse(&engine, &connection_string)?;
    let pool = open_database_pool(engine, &connection_string).await?;
    let tables = tokio::time::timeout(DATABASE_QUERY_TIMEOUT, list_database_tables(&pool, engine))
        .await
        .map_err(|_| "Database table discovery timed out after 20 seconds.".to_string())?;
    pool.close().await;
    tables
}

#[tauri::command]
async fn execute_database_query(
    engine: String,
    connection_string: String,
    query: String,
) -> Result<DatabaseQueryResult, String> {
    let engine = DatabaseEngine::parse(&engine, &connection_string)?;
    validate_database_query(&query)?;
    let pool = open_database_pool(engine, &connection_string).await?;
    let result = tokio::time::timeout(DATABASE_QUERY_TIMEOUT, run_database_query(&pool, &query))
        .await
        .map_err(|_| "Database query timed out after 20 seconds.".to_string())?;
    pool.close().await;
    result
}

#[tauri::command]
fn get_kali_environment() -> Result<KaliEnvironment, String> {
    detect_kali_environment()
}

#[tauri::command]
fn launch_kali_environment(distribution_name: String) -> Result<(), String> {
    let environment = detect_kali_environment()?;
    let Some(installed_distribution) = environment
        .distributions
        .iter()
        .find(|name| name.eq_ignore_ascii_case(&distribution_name))
    else {
        return Err("Choose an installed Kali WSL distribution.".to_string());
    };
    if !installed_distribution.to_lowercase().contains("kali") {
        return Err("Only an installed Kali WSL distribution can be opened here.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("wsl.exe")
            .args(["--distribution", installed_distribution.as_str()])
            .creation_flags(CREATE_NEW_CONSOLE)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Could not open the Kali WSL terminal.".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Kali WSL integration is available on Windows only.".to_string())
    }
}

#[tauri::command]
fn get_tor_browser_status() -> TorBrowserStatus {
    let executable = find_tor_browser_executable();
    TorBrowserStatus {
        installed: executable.is_some(),
        executable: executable.map(|path| path.to_string_lossy().into_owned()),
    }
}

#[tauri::command]
fn launch_tor_browser() -> Result<(), String> {
    let executable = find_tor_browser_executable()
        .ok_or_else(|| "Tor Browser was not found in its common Windows install locations.".to_string())?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new(executable)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Could not open Tor Browser.".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = executable;
        Err("Tor Browser launch integration is currently available on Windows only.".to_string())
    }
}

fn find_tor_browser_executable() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let mut candidates = Vec::new();
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let profile = PathBuf::from(profile);
            candidates.push(
                profile
                    .join("Desktop")
                    .join("Tor Browser")
                    .join("Browser")
                    .join("firefox.exe"),
            );
            candidates.push(
                profile
                    .join("Downloads")
                    .join("Tor Browser")
                    .join("Browser")
                    .join("firefox.exe"),
            );
        }
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local_app_data)
                .join("Programs")
                .join("Tor Browser")
                .join("Browser")
                .join("firefox.exe"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(program_files)
                .join("Tor Browser")
                .join("Browser")
                .join("firefox.exe"));
        }
        candidates.into_iter().find(|candidate| {
            fs::symlink_metadata(candidate)
                .map(|metadata| metadata.file_type().is_file())
                .unwrap_or(false)
        })
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

fn detect_kali_environment() -> Result<KaliEnvironment, String> {
    #[cfg(target_os = "windows")]
    {
        let mut command = Command::new("wsl.exe");
        command.args(["--list", "--quiet"]);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        hide_console_window(&mut command);
        let child = match command.spawn() {
            Ok(child) => child,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(KaliEnvironment {
                    wsl_available: false,
                    distributions: Vec::new(),
                    kali_distribution: None,
                });
            }
            Err(_) => return Err("Could not check the installed WSL distributions.".to_string()),
        };
        let (status, output, timed_out, truncated) =
            execute_child_capture_bytes(child, COMMAND_TIMEOUT)?;
        if timed_out {
            return Err("Checking WSL distributions timed out.".to_string());
        }
        if truncated {
            return Err("The WSL distribution list exceeded the output limit.".to_string());
        }
        if !status.success() {
            return Err(
                "WSL could not list installed distributions. Check WSL with `wsl --status`."
                    .to_string(),
            );
        }
        let distributions = parse_wsl_distribution_list(&output);
        let kali_distribution = distributions
            .iter()
            .find(|name| name.to_lowercase().contains("kali"))
            .cloned();
        Ok(KaliEnvironment {
            wsl_available: true,
            distributions,
            kali_distribution,
        })
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(KaliEnvironment {
            wsl_available: false,
            distributions: Vec::new(),
            kali_distribution: None,
        })
    }
}

fn parse_wsl_distribution_list(output: &[u8]) -> Vec<String> {
    let decoded = if output.contains(&0) && output.len() % 2 == 0 {
        let utf16 = output
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect::<Vec<_>>();
        String::from_utf16_lossy(&utf16)
    } else {
        String::from_utf8_lossy(output).into_owned()
    };
    decoded
        .trim_start_matches('\u{feff}')
        .lines()
        .map(|line| line.trim().trim_start_matches('*').trim().to_string())
        .filter(|line| !line.is_empty())
        .collect()
}

impl DatabaseEngine {
    fn parse(engine: &str, connection_string: &str) -> Result<Self, String> {
        if connection_string.trim().is_empty()
            || connection_string.len() > MAX_DATABASE_CONNECTION_STRING_BYTES
            || connection_string.chars().any(char::is_control)
        {
            return Err("Enter a valid database connection URL no longer than 4 KiB.".to_string());
        }
        match engine {
            "postgres"
                if connection_string.starts_with("postgres://")
                    || connection_string.starts_with("postgresql://") =>
            {
                Ok(Self::Postgres)
            }
            "mysql" if connection_string.starts_with("mysql://") => Ok(Self::MySql),
            "postgres" => {
                Err("PostgreSQL connection URLs must use postgres:// or postgresql://.".to_string())
            }
            "mysql" => Err("MySQL connection URLs must use mysql://.".to_string()),
            _ => Err("Choose PostgreSQL or MySQL.".to_string()),
        }
    }

    fn table_listing_query(self) -> &'static str {
        match self {
            Self::Postgres => {
                "SELECT table_schema, table_name FROM information_schema.tables \
                 WHERE table_schema NOT IN ('pg_catalog', 'information_schema') \
                 AND table_type = 'BASE TABLE' ORDER BY table_schema, table_name"
            }
            Self::MySql => {
                "SELECT table_schema, table_name FROM information_schema.tables \
                 WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' \
                 ORDER BY table_schema, table_name"
            }
        }
    }
}

async fn open_database_pool(
    engine: DatabaseEngine,
    connection_string: &str,
) -> Result<sqlx::AnyPool, String> {
    sqlx::any::install_default_drivers();
    tokio::time::timeout(
        DATABASE_CONNECT_TIMEOUT,
        AnyPoolOptions::new()
            .max_connections(1)
            .connect(connection_string),
    )
    .await
    .map_err(|_| {
        format!(
            "{} database connection timed out after 10 seconds.",
            engine.label()
        )
    })?
    .map_err(|_| {
        format!(
            "Could not connect to the {} database. Check the URL, credentials, server, and network access.",
            engine.label()
        )
    })
}

impl DatabaseEngine {
    fn label(self) -> &'static str {
        match self {
            Self::Postgres => "PostgreSQL",
            Self::MySql => "MySQL",
        }
    }
}

async fn list_database_tables(
    pool: &sqlx::AnyPool,
    engine: DatabaseEngine,
) -> Result<Vec<DatabaseTable>, String> {
    const MAX_TABLES: usize = 2000;
    let mut stream = sqlx::query::<Any>(engine.table_listing_query()).fetch(pool);
    let mut tables = Vec::new();
    while let Some(row) = stream.next().await {
        let row = row.map_err(|_| "Could not read the database table list.".to_string())?;
        if tables.len() >= MAX_TABLES {
            return Err(format!(
                "Database Studio displays at most {MAX_TABLES} tables."
            ));
        }
        let schema = row
            .try_get::<String, _>(0)
            .map_err(|_| "The database returned an invalid table schema.".to_string())?;
        let name = row
            .try_get::<String, _>(1)
            .map_err(|_| "The database returned an invalid table name.".to_string())?;
        tables.push(DatabaseTable { schema, name });
    }
    Ok(tables)
}

fn validate_database_query(query: &str) -> Result<(), String> {
    if query.trim().is_empty()
        || query.len() > MAX_DATABASE_QUERY_BYTES
        || query
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\r' | '\t'))
    {
        return Err("Enter one SQL statement no larger than 64 KiB.".to_string());
    }
    Ok(())
}

async fn run_database_query(
    pool: &sqlx::AnyPool,
    query: &str,
) -> Result<DatabaseQueryResult, String> {
    let mut stream = sqlx::query::<Any>(query).fetch(pool);
    let mut columns = Vec::new();
    let mut rows = Vec::new();
    let mut total_bytes = 0_usize;
    let mut truncated = false;

    'rows: while let Some(row) = stream.next().await {
        let row = row.map_err(|error| format!("The SQL query failed: {error}"))?;
        if rows.len() >= MAX_DATABASE_RESULT_ROWS {
            truncated = true;
            break;
        }
        if columns.is_empty() {
            columns = row
                .columns()
                .iter()
                .map(|column| column.name().to_string())
                .collect();
            if columns.len() > MAX_DATABASE_RESULT_COLUMNS {
                return Err(format!(
                    "Database Studio displays at most {MAX_DATABASE_RESULT_COLUMNS} result columns."
                ));
            }
        }

        let mut values = Vec::with_capacity(columns.len());
        for index in 0..columns.len() {
            let mut value = database_cell_as_string(&row, index)?;
            let remaining = MAX_DATABASE_RESULT_BYTES.saturating_sub(total_bytes);
            if value.len() > remaining {
                let mut end = remaining;
                while !value.is_char_boundary(end) {
                    end = end.saturating_sub(1);
                }
                value.truncate(end);
                truncated = true;
            }
            total_bytes = total_bytes.saturating_add(value.len());
            values.push(value);
            if truncated {
                break;
            }
        }
        rows.push(values);
        if truncated {
            break 'rows;
        }
    }

    Ok(DatabaseQueryResult {
        columns,
        rows,
        truncated,
    })
}

fn database_cell_as_string(row: &AnyRow, index: usize) -> Result<String, String> {
    let raw = row
        .try_get_raw(index)
        .map_err(|_| "Could not read a database result value.".to_string())?;
    if raw.is_null() {
        return Ok("NULL".to_string());
    }
    if let Ok(value) = row.try_get::<String, _>(index) {
        return Ok(value);
    }
    if let Ok(value) = row.try_get::<i64, _>(index) {
        return Ok(value.to_string());
    }
    if let Ok(value) = row.try_get::<f64, _>(index) {
        return Ok(value.to_string());
    }
    if let Ok(value) = row.try_get::<bool, _>(index) {
        return Ok(value.to_string());
    }
    if let Ok(value) = row.try_get::<Vec<u8>, _>(index) {
        return Ok(value.iter().map(|byte| format!("{byte:02x}")).collect());
    }
    Err(format!(
        "Database Studio cannot display values of type '{}'.",
        row.column(index).type_info().name()
    ))
}

fn inspect_git_repository_sync(path: &str) -> Result<GitRepositorySnapshot, String> {
    let root = canonical_git_repository(path)?;
    let status_output = run_git_read_only(
        &root,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--untracked-files=normal",
        ],
    )?;
    let (branch, ahead, behind, files) = parse_git_status(&status_output)?;
    let log_output = run_git_read_only(
        &root,
        &[
            "log",
            "-n",
            "20",
            "--date=iso-strict",
            "--pretty=format:%H%x1f%s%x1f%an%x1f%aI%x00",
        ],
    )?;
    let commits = parse_git_commits(&log_output)?;
    Ok(GitRepositorySnapshot {
        root: root.to_string_lossy().into_owned(),
        branch,
        ahead,
        behind,
        files,
        commits,
    })
}

fn read_git_file_diff_sync(path: &str, file_path: &str) -> Result<String, String> {
    let root = canonical_git_repository(path)?;
    let status_output = run_git_read_only(
        &root,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--untracked-files=normal",
        ],
    )?;
    let (_, _, _, files) = parse_git_status(&status_output)?;
    let file = files
        .iter()
        .find(|file| file.path == file_path)
        .ok_or_else(|| "Choose a changed file from the current repository status.".to_string())?;
    if file.status == "??" {
        return Err("Untracked files do not have a Git diff until they are added.".to_string());
    }
    run_git_read_only(
        &root,
        &[
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "HEAD",
            "--",
            file_path,
        ],
    )
}

fn stage_git_files_sync(path: &str, files: &[String]) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_GIT_STAGE_FILES {
        return Err(format!(
            "Select between 1 and {MAX_GIT_STAGE_FILES} changed files to stage."
        ));
    }
    let path_bytes = files
        .iter()
        .fold(0_usize, |total, file| total.saturating_add(file.len()));
    if path_bytes > MAX_GIT_STAGE_PATH_BYTES {
        return Err("The selected file paths exceed Git's safe staging limit.".to_string());
    }
    let root = canonical_git_repository(path)?;
    let status_output = run_git_read_only(
        &root,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--untracked-files=normal",
        ],
    )?;
    let (_, _, _, changed_files) = parse_git_status(&status_output)?;
    for file in files {
        if !changed_files.iter().any(|changed| changed.path == *file) {
            return Err(format!(
                "The selected file is no longer changed in this repository: {file}"
            ));
        }
    }

    let mut command = configured_git_command(&root);
    command.arg("add").arg("-A").arg("--").args(files);
    run_git_write(command, "stage the selected files")?;
    Ok(())
}

fn commit_git_changes_sync(path: &str, message: &str) -> Result<(), String> {
    let message = message.trim();
    if message.is_empty()
        || message.chars().count() > 4096
        || message
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\r' | '\t'))
    {
        return Err("Enter a commit message of 1–4096 characters.".to_string());
    }
    let root = canonical_git_repository(path)?;
    let status_output = run_git_read_only(
        &root,
        &[
            "status",
            "--porcelain=v1",
            "--branch",
            "-z",
            "--untracked-files=normal",
        ],
    )?;
    let (_, _, _, changed_files) = parse_git_status(&status_output)?;
    let has_staged_changes = changed_files
        .iter()
        .any(|file| file.status != "??" && file.status.as_bytes()[0] != b' ');
    if !has_staged_changes {
        return Err("Stage at least one changed file before committing.".to_string());
    }

    let mut command = configured_git_command(&root);
    command.arg("commit").arg("--message").arg(message);
    run_git_write_with_timeout(command, "create the commit", GIT_WRITE_TIMEOUT)?;
    Ok(())
}

fn push_git_changes_sync(path: &str) -> Result<(), String> {
    let root = canonical_git_repository(path)?;
    let upstream = run_git_read_only(
        &root,
        &[
            "rev-parse",
            "--abbrev-ref",
            "--symbolic-full-name",
            "@{upstream}",
        ],
    )
    .map_err(|error| {
        format!("This branch needs a configured upstream before it can be pushed. {error}")
    })?;
    let remotes = run_git_read_only(&root, &["remote"])?;
    let (remote, remote_branch) = remotes
        .lines()
        .filter_map(|remote| {
            upstream
                .trim()
                .strip_prefix(&format!("{remote}/"))
                .map(|branch| (remote, branch))
        })
        .max_by_key(|(remote, _)| remote.len())
        .ok_or_else(|| "Could not resolve this branch's configured upstream.".to_string())?;
    if remote_branch.is_empty() {
        return Err("Could not resolve this branch's configured upstream.".to_string());
    }
    let mut command = configured_git_command(&root);
    command
        .arg("push")
        .arg(remote)
        .arg(format!("HEAD:refs/heads/{remote_branch}"));
    run_git_write_with_timeout(
        command,
        "push to the configured upstream",
        GIT_WRITE_TIMEOUT,
    )?;
    Ok(())
}

fn canonical_git_repository(path: &str) -> Result<PathBuf, String> {
    let path = path.trim();
    if path.is_empty() || path.len() > 4096 || path.chars().any(char::is_control) {
        return Err("Enter a valid local repository folder path.".to_string());
    }
    let directory = Path::new(path)
        .canonicalize()
        .map_err(|error| format!("Could not open the repository folder: {error}"))?;
    if !directory.is_dir() {
        return Err("The selected repository path is not a folder.".to_string());
    }
    let root = run_git_read_only(&directory, &["rev-parse", "--show-toplevel"])?;
    PathBuf::from(root.trim())
        .canonicalize()
        .map_err(|error| format!("Could not resolve the Git repository root: {error}"))
}

fn run_git_read_only(repository: &Path, arguments: &[&str]) -> Result<String, String> {
    let mut command = configured_git_command(repository);
    command.args(arguments);
    let result = execute_command(command, GIT_COMMAND_TIMEOUT)
        .map_err(|error| format!("Git Studio could not run Git: {error}"))?;
    if result.timed_out {
        return Err("Git did not finish within 10 seconds.".to_string());
    }
    if result.output_truncated {
        return Err("Git returned too much output to display safely.".to_string());
    }
    if result.exit_code != Some(0) {
        let detail = result.stderr.trim();
        return Err(if detail.is_empty() {
            "Git could not inspect this repository.".to_string()
        } else {
            format!("Git could not inspect this repository: {detail}")
        });
    }
    Ok(result.stdout)
}

fn configured_git_command(repository: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .arg("--no-pager")
        .arg("--no-optional-locks")
        .arg("-c")
        .arg("core.fsmonitor=false")
        .arg("-C")
        .arg(repository)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0");
    #[cfg(target_os = "windows")]
    hide_console_window(&mut command);
    command
}

fn run_git_write(command: Command, action: &str) -> Result<String, String> {
    run_git_write_with_timeout(command, action, GIT_COMMAND_TIMEOUT)
}

fn run_git_write_with_timeout(
    command: Command,
    action: &str,
    timeout: Duration,
) -> Result<String, String> {
    let result = execute_command(command, timeout)
        .map_err(|error| format!("Git could not {action}: {error}"))?;
    if result.timed_out {
        return Err(format!(
            "Git did not {action} within {} seconds.",
            timeout.as_secs()
        ));
    }
    if result.output_truncated {
        return Err(format!(
            "Git returned too much output while trying to {action}."
        ));
    }
    if result.exit_code != Some(0) {
        let detail = if result.stderr.trim().is_empty() {
            result.stdout.trim()
        } else {
            result.stderr.trim()
        };
        return Err(if detail.is_empty() {
            format!("Git could not {action}.")
        } else {
            format!("Git could not {action}: {detail}")
        });
    }
    Ok(result.stdout)
}

fn parse_git_status(output: &str) -> Result<(String, u32, u32, Vec<GitChangedFile>), String> {
    let mut records = output.split('\0');
    let header = records
        .next()
        .ok_or_else(|| "Git returned no repository status.".to_string())?;
    let branch_info = header
        .strip_prefix("## ")
        .ok_or_else(|| "Git returned an invalid branch status.".to_string())?;
    let branch_info = branch_info.trim();
    let branch = branch_info
        .split("...")
        .next()
        .unwrap_or(branch_info)
        .split(" [")
        .next()
        .unwrap_or(branch_info)
        .trim();
    let branch = if branch == "HEAD (no branch)" {
        "Detached HEAD".to_string()
    } else {
        branch.to_string()
    };
    let tracking = branch_info
        .split_once('[')
        .map(|(_, details)| details.trim_end_matches(']'))
        .unwrap_or_default();
    let parse_count = |prefix: &str| {
        tracking
            .split(',')
            .find_map(|part| part.trim().strip_prefix(prefix))
            .and_then(|value| value.parse::<u32>().ok())
            .unwrap_or(0)
    };
    let ahead = parse_count("ahead ");
    let behind = parse_count("behind ");
    let mut files = Vec::new();
    while let Some(record) = records.next() {
        if record.is_empty() {
            continue;
        }
        if record.len() < 4 || record.as_bytes().get(2) != Some(&b' ') {
            return Err("Git returned an invalid changed-file record.".to_string());
        }
        let status = record[..2].to_string();
        let path = record[3..].to_string();
        if path.is_empty() {
            return Err("Git returned a changed file without a path.".to_string());
        }
        if status.contains('R') || status.contains('C') {
            let _ = records.next();
        }
        files.push(GitChangedFile { path, status });
    }
    Ok((branch, ahead, behind, files))
}

fn parse_git_commits(output: &str) -> Result<Vec<GitCommit>, String> {
    output
        .split('\0')
        .filter(|record| !record.is_empty())
        .map(|record| {
            let fields: Vec<&str> = record.split('\u{1f}').collect();
            if fields.len() != 4 || fields[0].is_empty() || fields[3].is_empty() {
                return Err("Git returned an invalid commit record.".to_string());
            }
            Ok(GitCommit {
                hash: fields[0].to_string(),
                short_hash: fields[0].chars().take(8).collect(),
                subject: fields[1].to_string(),
                author: fields[2].to_string(),
                committed_at: fields[3].to_string(),
            })
        })
        .collect()
}

#[tauri::command]
fn get_local_processes(system: State<'_, Mutex<System>>) -> Result<Vec<LocalProcess>, String> {
    let mut system = system
        .lock()
        .map_err(|error| format!("Failed to lock system monitor: {error}"))?;

    system.refresh_processes();
    let mut processes = system
        .processes()
        .iter()
        .map(|(pid, process)| LocalProcess {
            pid: pid.as_u32(),
            name: process.name().to_string(),
            executable: process
                .exe()
                .and_then(Path::file_name)
                .map(|name| name.to_string_lossy().into_owned()),
            cpu_usage_percent: process.cpu_usage(),
            memory_bytes: process.memory(),
        })
        .collect::<Vec<_>>();
    processes.sort_by(|left, right| right.memory_bytes.cmp(&left.memory_bytes));
    processes.truncate(250);
    Ok(processes)
}

#[tauri::command]
fn get_network_interfaces() -> Vec<NetworkInterface> {
    let networks = Networks::new_with_refreshed_list();
    let mut interfaces = networks
        .iter()
        .map(|(name, network)| NetworkInterface {
            name: name.clone(),
            received_bytes: network.received(),
            transmitted_bytes: network.transmitted(),
            total_received_bytes: network.total_received(),
            total_transmitted_bytes: network.total_transmitted(),
        })
        .collect::<Vec<_>>();
    interfaces.sort_by(|left, right| left.name.cmp(&right.name));
    interfaces
}

#[tauri::command]
fn list_saved_projects(app: AppHandle) -> Result<Vec<SavedProject>, String> {
    let projects_dir = projects_directory(&app)?;
    if !projects_dir.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(&projects_dir)
        .map_err(|error| format!("Could not list local projects: {error}"))?;
    let mut projects = Vec::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("Could not read a local project entry: {error}"))?;
        if !entry
            .file_type()
            .map_err(|error| format!("Could not inspect a local project entry: {error}"))?
            .is_dir()
        {
            continue;
        }

        let metadata_path = entry.path().join(".trojan-project.json");
        if !metadata_path.exists() {
            continue;
        }
        let metadata = fs::read(&metadata_path)
            .map_err(|error| format!("Could not read project metadata: {error}"))?;
        let mut project: SavedProject = serde_json::from_slice(&metadata)
            .map_err(|error| format!("Could not parse project metadata: {error}"))?;
        project.path = entry.path().display().to_string();
        projects.push(project);
    }
    projects.sort_by(|left, right| right.created_at_unix_ms.cmp(&left.created_at_unix_ms));
    Ok(projects)
}

#[tauri::command]
fn save_generated_project(
    app: AppHandle,
    request: SaveProjectRequest,
) -> Result<SavedProject, String> {
    validate_project_id(&request.id)?;
    validate_project_name(&request.name)?;
    validate_project_files(&request.files)?;

    let projects_dir = projects_directory(&app)?;
    fs::create_dir_all(&projects_dir)
        .map_err(|error| format!("Could not create the local projects directory: {error}"))?;
    let project_dir = projects_dir.join(&request.id);
    fs::create_dir(&project_dir).map_err(|error| {
        format!("Could not create project workspace (it may already exist): {error}")
    })?;

    for file in &request.files {
        let relative_path = validate_project_file_path(&file.path)?;
        let destination = project_dir.join(relative_path);
        let parent = destination
            .parent()
            .ok_or_else(|| "A generated file path has no parent directory.".to_string())?;
        fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create a project subdirectory: {error}"))?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&destination)
            .map_err(|error| format!("Could not create a generated project file: {error}"))?;
        output
            .write_all(file.content.as_bytes())
            .map_err(|error| format!("Could not write a generated project file: {error}"))?;
    }

    let project = SavedProject {
        id: request.id,
        name: request.name.trim().to_string(),
        path: project_dir.display().to_string(),
        file_count: request.files.len(),
        created_at_unix_ms: unix_timestamp_ms()?,
    };
    let metadata = serde_json::to_vec_pretty(&project)
        .map_err(|error| format!("Could not serialize project metadata: {error}"))?;
    fs::write(project_dir.join(".trojan-project.json"), metadata)
        .map_err(|error| format!("Could not save project metadata: {error}"))?;
    Ok(project)
}

#[tauri::command]
fn list_script_modules(app: AppHandle) -> Result<Vec<ScriptModule>, String> {
    let modules_dir = script_modules_directory(&app)?;
    if !modules_dir.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(&modules_dir)
        .map_err(|error| format!("Could not list local script modules: {error}"))?;
    let mut modules = Vec::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("Could not read a script module entry: {error}"))?;
        if entry
            .path()
            .extension()
            .and_then(|extension| extension.to_str())
            != Some("json")
        {
            continue;
        }
        if !entry
            .file_type()
            .map_err(|error| format!("Could not inspect a script module entry: {error}"))?
            .is_file()
        {
            continue;
        }
        let contents = fs::read(entry.path())
            .map_err(|error| format!("Could not read a saved script module: {error}"))?;
        let module: ScriptModule = serde_json::from_slice(&contents)
            .map_err(|error| format!("Could not parse a saved script module: {error}"))?;
        validate_script_module(&module.id, &module.name, &module.language, &module.source)?;
        if entry.path().file_stem().and_then(|stem| stem.to_str()) != Some(module.id.as_str()) {
            return Err("A saved script module has an inconsistent identifier.".to_string());
        }
        modules.push(module);
    }
    if modules.len() > MAX_SCRIPT_MODULES {
        return Err(
            "The local script-module directory contains more entries than TROJAN supports."
                .to_string(),
        );
    }
    modules.sort_by(|left, right| right.updated_at_unix_ms.cmp(&left.updated_at_unix_ms));
    Ok(modules)
}

#[tauri::command]
fn save_script_module(
    app: AppHandle,
    request: SaveScriptModuleRequest,
) -> Result<ScriptModule, String> {
    validate_script_module(
        &request.id,
        &request.name,
        &request.language,
        &request.source,
    )?;
    let modules_dir = script_modules_directory(&app)?;
    fs::create_dir_all(&modules_dir)
        .map_err(|error| format!("Could not create the local script-module directory: {error}"))?;
    let destination = modules_dir.join(format!("{}.json", request.id));
    if !destination.exists() {
        let existing_count = fs::read_dir(&modules_dir)
            .map_err(|error| format!("Could not count saved script modules: {error}"))?
            .filter_map(Result::ok)
            .filter(|entry| {
                entry
                    .path()
                    .extension()
                    .and_then(|extension| extension.to_str())
                    == Some("json")
            })
            .count();
        if existing_count >= MAX_SCRIPT_MODULES {
            return Err(format!(
                "TROJAN supports up to {MAX_SCRIPT_MODULES} local script modules."
            ));
        }
    }

    let module = ScriptModule {
        id: request.id,
        name: request.name.trim().to_string(),
        language: request.language,
        source: request.source,
        updated_at_unix_ms: unix_timestamp_ms()?,
    };
    let contents = serde_json::to_vec_pretty(&module)
        .map_err(|error| format!("Could not serialize the script module: {error}"))?;
    fs::write(destination, contents)
        .map_err(|error| format!("Could not save the local script module: {error}"))?;
    Ok(module)
}

#[tauri::command]
fn delete_script_module(app: AppHandle, id: String) -> Result<(), String> {
    validate_project_id(&id)?;
    let module_path = script_modules_directory(&app)?.join(format!("{id}.json"));
    fs::remove_file(module_path)
        .map_err(|error| format!("Could not delete the local script module: {error}"))
}

#[tauri::command]
async fn run_terminal_command(command: String) -> Result<CommandResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_terminal_command_sync(&command))
        .await
        .map_err(|error| format!("The terminal command task failed: {error}"))?
}

#[tauri::command]
async fn run_python_module(source: String) -> Result<CommandResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_python_module_sync(&source))
        .await
        .map_err(|error| format!("The Python module task failed: {error}"))?
}

fn validate_script_module(
    id: &str,
    name: &str,
    language: &str,
    source: &str,
) -> Result<(), String> {
    validate_project_id(id)?;
    validate_project_name(name)?;
    if language != "javascript" && language != "python" {
        return Err("Script modules must use JavaScript or Python.".to_string());
    }
    if source.trim().is_empty() || source.len() > MAX_SCRIPT_BYTES {
        return Err("Script modules must contain source code no larger than 128 KiB.".to_string());
    }
    Ok(())
}

fn script_modules_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("modules"))
        .map_err(|error| format!("Could not locate TROJAN's local data directory: {error}"))
}

fn run_terminal_command_sync(command: &str) -> Result<CommandResult, String> {
    if command.trim().is_empty() {
        return Err("Enter a PowerShell command first.".to_string());
    }
    if command.len() > MAX_TERMINAL_COMMAND_BYTES {
        return Err("PowerShell commands are limited to 8 KiB.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let mut process = Command::new("powershell.exe");
        process.args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            command,
        ]);
        hide_console_window(&mut process);
        execute_command(process, COMMAND_TIMEOUT)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = command;
        Err("The embedded PowerShell terminal is currently supported on Windows only.".to_string())
    }
}

fn run_python_module_sync(source: &str) -> Result<CommandResult, String> {
    if source.trim().is_empty() || source.len() > MAX_SCRIPT_BYTES {
        return Err("Python modules must contain source code no larger than 128 KiB.".to_string());
    }
    #[cfg(target_os = "windows")]
    let process = {
        let mut process = Command::new("py.exe");
        process.args(["-3", "-"]);
        hide_console_window(&mut process);
        process
    };
    #[cfg(not(target_os = "windows"))]
    let mut process = {
        let mut process = Command::new("python3");
        process.arg("-");
        process
    };
    execute_command_with_input(process, COMMAND_TIMEOUT, Some(source.as_bytes()))
}

#[cfg(target_os = "windows")]
fn hide_console_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(CREATE_NO_WINDOW);
}

fn execute_command(command: Command, timeout: Duration) -> Result<CommandResult, String> {
    execute_command_with_input(command, timeout, None)
}

fn execute_command_with_input(
    mut command: Command,
    timeout: Duration,
    input: Option<&[u8]>,
) -> Result<CommandResult, String> {
    command
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start the requested local command: {error}"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not capture command output.".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Could not capture command errors.".to_string())?;
    let stdout_reader = thread::spawn(move || read_capped_output(stdout));
    let stderr_reader = thread::spawn(move || read_capped_output(stderr));
    if let Some(input) = input {
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Could not provide source code to the local interpreter.".to_string())?;
        if let Err(error) = stdin.write_all(input) {
            let _ = child.kill();
            return Err(format!(
                "Could not provide source code to the local interpreter: {error}"
            ));
        }
    }
    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                return Err(format!("Could not check the local command status: {error}"));
            }
        }
        if started.elapsed() >= timeout {
            timed_out = true;
            child.kill().map_err(|error| {
                format!("Could not stop the command after its time limit: {error}")
            })?;
            break child.wait().map_err(|error| {
                format!("Could not collect the stopped command status: {error}")
            })?;
        }
        thread::sleep(Duration::from_millis(40));
    };

    let stdout_result = stdout_reader
        .join()
        .map_err(|_| "The command output reader stopped unexpectedly.".to_string())??;
    let (stderr, stderr_truncated) = stderr_reader
        .join()
        .map_err(|_| "The command error reader stopped unexpectedly.".to_string())??;
    let (stdout, stdout_truncated) = stdout_result;
    Ok(CommandResult {
        stdout,
        stderr,
        exit_code: status.code(),
        timed_out,
        output_truncated: stdout_truncated || stderr_truncated,
    })
}

fn execute_child_capture_bytes(
    mut child: std::process::Child,
    timeout: Duration,
) -> Result<(std::process::ExitStatus, Vec<u8>, bool, bool), String> {
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Could not capture WSL output.".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Could not capture WSL errors.".to_string())?;
    let stdout_reader = thread::spawn(move || read_capped_output_bytes(stdout));
    let stderr_reader = thread::spawn(move || read_capped_output(stderr));
    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(_) => {
                let _ = child.kill();
                return Err("Could not check the WSL process status.".to_string());
            }
        }
        if started.elapsed() >= timeout {
            timed_out = true;
            child
                .kill()
                .map_err(|_| "Could not stop the WSL check after its time limit.".to_string())?;
            break child
                .wait()
                .map_err(|_| "Could not collect the stopped WSL process status.".to_string())?;
        }
        thread::sleep(Duration::from_millis(40));
    };
    let (stdout, stdout_truncated) = stdout_reader
        .join()
        .map_err(|_| "The WSL output reader stopped unexpectedly.".to_string())??;
    let (_, stderr_truncated) = stderr_reader
        .join()
        .map_err(|_| "The WSL error reader stopped unexpectedly.".to_string())??;
    Ok((
        status,
        stdout,
        timed_out,
        stdout_truncated || stderr_truncated,
    ))
}

fn read_capped_output(mut reader: impl Read) -> Result<(String, bool), String> {
    let (output, truncated) = read_capped_output_bytes(&mut reader)?;
    Ok((String::from_utf8_lossy(&output).into_owned(), truncated))
}

fn read_capped_output_bytes(mut reader: impl Read) -> Result<(Vec<u8>, bool), String> {
    let mut output = Vec::new();
    let mut buffer = [0; 4096];
    let mut truncated = false;
    loop {
        match reader.read(&mut buffer) {
            Ok(0) => break,
            Err(error) => return Err(format!("Could not read command output: {error}")),
            Ok(read) => {
                let remaining = MAX_COMMAND_OUTPUT_BYTES.saturating_sub(output.len());
                let retained = read.min(remaining);
                output.extend_from_slice(&buffer[..retained]);
                truncated |= retained < read;
            }
        }
    }
    Ok((output, truncated))
}

fn projects_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("projects"))
        .map_err(|error| format!("Could not locate TROJAN's local data directory: {error}"))
}

fn validate_project_id(id: &str) -> Result<(), String> {
    let valid = id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if [8, 13, 18, 23].contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    if valid {
        Ok(())
    } else {
        Err("The project ID must be a UUID.".to_string())
    }
}

fn validate_project_name(name: &str) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 120 || name.chars().any(char::is_control) {
        return Err(
            "Project names must be 1–120 characters and cannot contain control characters."
                .to_string(),
        );
    }
    Ok(())
}

fn validate_project_file_path(path: &str) -> Result<PathBuf, String> {
    if path.is_empty() || path.len() > 240 || path.contains('\\') {
        return Err("A generated file has an invalid path.".to_string());
    }
    let segments = path.split('/').collect::<Vec<_>>();
    if segments.iter().any(|segment| {
        let base_name = segment
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end_matches(' ')
            .to_ascii_uppercase();
        let reserved_device_name = matches!(base_name.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (base_name.len() == 4
                && (base_name.starts_with("COM") || base_name.starts_with("LPT"))
                && matches!(base_name.as_bytes()[3], b'1'..=b'9'));
        segment.is_empty()
            || *segment == "."
            || *segment == ".."
            || segment.ends_with('.')
            || segment.ends_with(' ')
            || segment
                .chars()
                .any(|character| character.is_control() || "<>:\"|?*".contains(character))
            || reserved_device_name
    }) {
        return Err(
            "Generated file paths contain an unsafe or Windows-reserved segment.".to_string(),
        );
    }

    let path = Path::new(path);
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => normalized.push(part),
            _ => {
                return Err(
                    "Generated file paths must stay inside the project workspace.".to_string(),
                )
            }
        }
    }
    if normalized.as_os_str().is_empty()
        || normalized
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case(".trojan-project.json"))
    {
        return Err("A generated file has a reserved or empty path.".to_string());
    }
    Ok(normalized)
}

fn validate_project_files(files: &[GeneratedProjectFile]) -> Result<(), String> {
    if files.is_empty() || files.len() > MAX_PROJECT_FILES {
        return Err(format!(
            "Projects must contain between 1 and {MAX_PROJECT_FILES} files."
        ));
    }
    let mut paths = BTreeSet::new();
    let mut total_bytes = 0usize;
    for file in files {
        validate_project_file_path(&file.path)?;
        if !paths.insert(file.path.to_lowercase()) {
            return Err("A generated project contains duplicate file paths.".to_string());
        }
        if file.content.len() > MAX_PROJECT_FILE_BYTES {
            return Err("A generated project file exceeds the 256 KiB size limit.".to_string());
        }
        total_bytes = total_bytes
            .checked_add(file.content.len())
            .ok_or_else(|| "The generated project exceeds its size limit.".to_string())?;
    }
    if total_bytes > MAX_PROJECT_BYTES {
        return Err("Generated projects cannot exceed 2 MiB of file content.".to_string());
    }
    Ok(())
}

fn unix_timestamp_ms() -> Result<u64, String> {
    let duration = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| format!("System clock is before UNIX epoch: {error}"))?;
    Ok(duration.as_millis() as u64)
}

#[tauri::command]
fn get_taskbar_apps(system: State<'_, Mutex<System>>) -> Result<Vec<taskbar::TaskbarApp>, String> {
    taskbar::get_taskbar_apps(system)
}

#[tauri::command]
fn request_graceful_app_close(pid: u32) -> Result<(), String> {
    taskbar::request_graceful_app_close(pid)
}

#[tauri::command]
fn store_ai_api_key(provider_id: String, api_key: String) -> Result<(), String> {
    credentials::store_api_key(&provider_id, &api_key)
}

#[tauri::command]
fn read_ai_api_key(provider_id: String) -> Result<Option<String>, String> {
    credentials::read_api_key(&provider_id)
}

#[tauri::command]
fn delete_ai_api_key(provider_id: String) -> Result<(), String> {
    credentials::delete_api_key(&provider_id)
}

fn model_files_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("local-models"))
        .map_err(|error| format!("Could not locate TROJAN's local model directory: {error}"))
}

fn model_file_details(path: &Path) -> Result<LocalModelFile, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("Could not inspect local model file: {error}"))?;
    if !metadata.file_type().is_file() {
        return Err("The selected model path is not a regular file.".to_string());
    }
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "The model filename is not valid UTF-8.".to_string())?
        .to_string();
    Ok(LocalModelFile {
        runtime_model_name: localai_model_name(&name),
        name,
        size_bytes: metadata.len(),
    })
}

fn localai_model_name(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("model");
    let normalized = stem
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    format!(
        "trojan-{}",
        if normalized.is_empty() {
            "model"
        } else {
            &normalized
        }
    )
}

fn localai_model_config(file_name: &str) -> String {
    let escaped_file_name = file_name.replace('\\', "\\\\").replace('"', "\\\"");
    format!(
        "name: {}\nbackend: llama-cpp\nparameters:\n  model: \"{}\"\n",
        localai_model_name(file_name),
        escaped_file_name
    )
}

#[cfg(target_os = "windows")]
fn pick_gguf_file() -> Result<Option<PathBuf>, String> {
    use windows_sys::Win32::UI::Controls::Dialogs::{
        CommDlgExtendedError, GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_PATHMUSTEXIST,
        OPENFILENAMEW,
    };

    let filter = "GGUF model files\0*.gguf\0All files\0*.*\0\0"
        .encode_utf16()
        .collect::<Vec<_>>();
    let title = "Add a local GGUF model\0"
        .encode_utf16()
        .collect::<Vec<_>>();
    let mut file_buffer = vec![0u16; 32_768];
    let mut dialog: OPENFILENAMEW = unsafe { std::mem::zeroed() };
    dialog.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
    dialog.lpstrFilter = filter.as_ptr();
    dialog.lpstrFile = file_buffer.as_mut_ptr();
    dialog.nMaxFile = file_buffer.len() as u32;
    dialog.lpstrTitle = title.as_ptr();
    dialog.Flags = OFN_EXPLORER | OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST;

    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        let error = unsafe { CommDlgExtendedError() };
        if error == 0 {
            return Ok(None);
        }
        return Err(format!(
            "The Windows model file picker failed (error {error})."
        ));
    }
    let end = file_buffer
        .iter()
        .position(|character| *character == 0)
        .unwrap_or(file_buffer.len());
    Ok(Some(PathBuf::from(String::from_utf16_lossy(
        &file_buffer[..end],
    ))))
}

#[cfg(not(target_os = "windows"))]
fn pick_gguf_file() -> Result<Option<PathBuf>, String> {
    Err("GGUF model import is currently available only on Windows.".to_string())
}

#[tauri::command]
fn list_local_model_files(app: AppHandle) -> Result<Vec<LocalModelFile>, String> {
    let directory = model_files_directory(&app)?;
    if !directory.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(&directory)
        .map_err(|error| format!("Could not list local AI models: {error}"))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("Could not read a local model entry: {error}"))?;
        let path = entry.path();
        if path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("gguf"))
        {
            files.push(model_file_details(&path)?);
        }
    }
    files.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    Ok(files)
}

#[tauri::command]
fn get_local_model_directory(app: AppHandle) -> Result<String, String> {
    model_files_directory(&app).map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
fn import_local_model_file(app: AppHandle) -> Result<Option<LocalModelFile>, String> {
    let Some(source) = pick_gguf_file()? else {
        return Ok(None);
    };
    if !source
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("gguf"))
    {
        return Err("Choose a model file with the .gguf extension.".to_string());
    }

    let source_details = model_file_details(&source)?;
    if source_details.size_bytes == 0 {
        return Err("The selected GGUF model file is empty.".to_string());
    }
    let directory = model_files_directory(&app)?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create the local model directory: {error}"))?;
    let destination = directory.join(&source_details.name);
    let mut input = fs::File::open(&source)
        .map_err(|error| format!("Could not open the selected model file: {error}"))?;
    let runtime_model_name = localai_model_name(&source_details.name);
    let config_path = directory.join(format!("{runtime_model_name}.yaml"));
    if config_path.exists() {
        return Err(format!(
            "A LocalAI model named '{runtime_model_name}' is already configured."
        ));
    }

    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&destination)
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                format!(
                    "A local model named '{}' is already imported.",
                    source_details.name
                )
            } else {
                format!("Could not create the local model file: {error}")
            }
        })?;
    if let Err(error) = std::io::copy(&mut input, &mut output) {
        drop(output);
        let _ = fs::remove_file(&destination);
        return Err(format!("Could not copy the selected model file: {error}"));
    }
    drop(output);
    let mut model_config = match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&config_path)
    {
        Ok(file) => file,
        Err(error) => {
            let _ = fs::remove_file(&destination);
            return Err(format!(
                "Could not create the LocalAI model configuration: {error}"
            ));
        }
    };
    if let Err(error) =
        model_config.write_all(localai_model_config(&source_details.name).as_bytes())
    {
        drop(model_config);
        let _ = fs::remove_file(&config_path);
        let _ = fs::remove_file(&destination);
        return Err(format!(
            "Could not write the LocalAI model configuration: {error}"
        ));
    }
    model_file_details(&destination).map(Some)
}

#[tauri::command]
fn delete_local_model_file(app: AppHandle, name: String) -> Result<(), String> {
    if name.is_empty()
        || name.len() > 255
        || name
            .chars()
            .any(|character| matches!(character, '/' | '\\' | ':'))
        || Path::new(&name)
            .file_name()
            .and_then(|value| value.to_str())
            != Some(name.as_str())
        || !Path::new(&name)
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("gguf"))
    {
        return Err("The local model filename is invalid.".to_string());
    }
    let path = model_files_directory(&app)?.join(&name);
    let metadata = fs::symlink_metadata(&path)
        .map_err(|error| format!("Could not inspect the local model file: {error}"))?;
    if !metadata.file_type().is_file() {
        return Err("The local model entry is not a regular file.".to_string());
    }
    let config_path =
        model_files_directory(&app)?.join(format!("{}.yaml", localai_model_name(&name)));
    fs::remove_file(&path)
        .map_err(|error| format!("Could not remove the local model file: {error}"))?;
    if config_path.exists() {
        fs::remove_file(&config_path).map_err(|error| {
            format!("Could not remove the LocalAI model configuration: {error}")
        })?;
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(System::new_all()))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_local_system_health,
            inspect_git_repository,
            read_git_file_diff,
            stage_git_files,
            commit_git_changes,
            push_git_changes,
            connect_database,
            execute_database_query,
            get_kali_environment,
            launch_kali_environment,
            get_tor_browser_status,
            launch_tor_browser,
            get_local_processes,
            get_network_interfaces,
            list_saved_projects,
            save_generated_project,
            list_script_modules,
            save_script_module,
            delete_script_module,
            run_terminal_command,
            run_python_module,
            get_taskbar_apps,
            request_graceful_app_close,
            store_ai_api_key,
            read_ai_api_key,
            delete_ai_api_key,
            list_local_model_files,
            get_local_model_directory,
            import_local_model_file,
            delete_local_model_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running TROJAN desktop application");
}

#[cfg(test)]
mod tests {
    use super::{
        parse_git_commits, parse_git_status, parse_wsl_distribution_list, validate_database_query,
        validate_project_file_path, validate_script_module, DatabaseEngine,
        MAX_DATABASE_CONNECTION_STRING_BYTES, MAX_DATABASE_QUERY_BYTES,
    };

    #[test]
    fn validates_database_engine_urls_and_query_limits() {
        assert!(DatabaseEngine::parse("postgres", "postgresql://localhost/app").is_ok());
        assert!(DatabaseEngine::parse("mysql", "mysql://localhost/app").is_ok());
        assert!(DatabaseEngine::parse("postgres", "mysql://localhost/app").is_err());
        assert!(DatabaseEngine::parse("sqlite", "sqlite://localhost/app").is_err());
        assert!(DatabaseEngine::parse(
            "mysql",
            &format!(
                "mysql://{}",
                "x".repeat(MAX_DATABASE_CONNECTION_STRING_BYTES)
            )
        )
        .is_err());
        assert!(validate_database_query("SELECT 1;").is_ok());
        assert!(validate_database_query(&"x".repeat(MAX_DATABASE_QUERY_BYTES + 1)).is_err());
        assert!(validate_database_query("   ").is_err());
    }

    #[test]
    fn parses_utf8_and_utf16_wsl_distribution_lists() {
        assert_eq!(
            parse_wsl_distribution_list(b"Ubuntu\r\n* kali-linux\r\n"),
            vec!["Ubuntu", "kali-linux"]
        );
        let utf16 = "* kali-linux\r\nUbuntu\r\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>();
        assert_eq!(
            parse_wsl_distribution_list(&utf16),
            vec!["kali-linux", "Ubuntu"]
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn terminal_executes_a_confirmed_powershell_command() {
        let result = super::run_terminal_command_sync("Write-Output 'TROJAN terminal test'")
            .expect("PowerShell should be available on Windows");
        assert_eq!(result.exit_code, Some(0));
        assert!(result.stdout.contains("TROJAN terminal test"));
    }

    #[test]
    fn accepts_safe_relative_project_paths() {
        assert!(validate_project_file_path("src/main.rs").is_ok());
        assert!(validate_project_file_path("docs/README.md").is_ok());
    }

    #[test]
    fn rejects_paths_that_escape_or_use_windows_special_names() {
        for path in [
            "../outside.txt",
            "C:/outside.txt",
            "src\\main.rs",
            "src/file:stream.txt",
            "src/CON.txt",
            "src/name.",
            "src/.TROJAN-PROJECT.JSON",
        ] {
            assert!(validate_project_file_path(path).is_err(), "accepted {path}");
        }
    }

    #[test]
    fn validates_supported_local_script_languages_and_size() {
        let id = "550e8400-e29b-41d4-a716-446655440000";
        assert!(validate_script_module(id, "My script", "javascript", "console.log('ok')").is_ok());
        assert!(validate_script_module(id, "My script", "python", "print('ok')").is_ok());
        assert!(validate_script_module(id, "My script", "bash", "echo unsafe").is_err());
        assert!(
            validate_script_module(id, "My script", "python", &"x".repeat(128 * 1024 + 1)).is_err()
        );
    }

    #[test]
    fn parses_git_branch_ahead_behind_and_changed_files() {
        let output = "## main...origin/main [ahead 2, behind 1]\0 M src/App.tsx\0?? notes.txt\0";
        let (branch, ahead, behind, files) =
            parse_git_status(output).expect("Git status should be parsed");

        assert_eq!(branch, "main");
        assert_eq!(ahead, 2);
        assert_eq!(behind, 1);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].status, " M");
        assert_eq!(files[0].path, "src/App.tsx");
        assert_eq!(files[1].status, "??");
        assert_eq!(files[1].path, "notes.txt");
    }

    #[test]
    fn parses_git_commit_fields_and_detached_branch() {
        let commits = parse_git_commits(
            "0123456789abcdef\u{1f}Initial commit\u{1f}Mickey\u{1f}2026-12-19T20:00:00-08:00\0",
        )
        .expect("Git commits should be parsed");
        let (branch, ahead, behind, files) =
            parse_git_status("## HEAD (no branch)\0").expect("Detached branch should be parsed");

        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].short_hash, "01234567");
        assert_eq!(commits[0].subject, "Initial commit");
        assert_eq!(commits[0].author, "Mickey");
        assert_eq!(branch, "Detached HEAD");
        assert_eq!(ahead, 0);
        assert_eq!(behind, 0);
        assert!(files.is_empty());
    }
}
