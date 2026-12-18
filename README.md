# TROJAN

Local-first desktop application with a React/Vite frontend and a Tauri desktop shell.

## Features

- **Overview:** live, read-only CPU, memory, process-count, uptime, host, and OS readings in the desktop app.
- **Modules:** import, author, save, and manually run local JavaScript and Python scripts. Classic JavaScript without ES module imports runs in a time-limited Web Worker; Python scripts run with the current Windows user's permissions and require confirmation. Five built-in tools are also available: System Monitor, read-only Process Explorer, selected-file SHA-256 File Inspector, offline npm Dependency Auditor, and aggregate Network Overview.
- **Terminal:** run a user-entered PowerShell command after reviewing and confirming it. Each command runs as the current Windows user in a separate process with execution-time and output limits.
- **AI Workbench:** chat with models from a locally installed Ollama instance, manage local Ollama connections, and request project drafts. Draft files are validated and previewed before you approve saving them.
- **Projects:** browse approved project files saved in TROJAN's application-data directory. Generated files are never executed by TROJAN.
- **Taskbar:** view visible titled windows owned by the current user and, after confirmation, request a normal close. TROJAN does not force-terminate processes or close background services.

The browser build cannot access native host telemetry, enumerate processes, read network counters, or save desktop projects. Those features show a desktop-app requirement rather than fabricated data.

## Local data and privacy

TROJAN has no cloud backend. Ollama must be installed separately, and users download/manage their own models. TROJAN only accepts loopback Ollama endpoints and stores connection settings and chat history unencrypted in the current browser profile. Prompts are sent to the selected local Ollama service; system metrics are not sent automatically.

Project files and script modules are stored unencrypted under TROJAN's per-user application-data directory. Generated projects are saved only after the user approves the file preview and are never run automatically. Script modules and terminal commands are run only when explicitly selected and confirmed; Python and PowerShell can read or change resources available to the Windows account.

Existing records from the retired Investigations page remain untouched in browser local storage under `trojan.investigations.v1`; the current app does not display or delete them.

## Install and run in a browser

```powershell
npm install
npm run dev
```

Open the local Vite URL printed by the development server.

## Desktop development and packaging

Install Rust stable for the MSVC target and [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/). In the Visual Studio installer, select **Desktop development with C++**, the MSVC x64/x86 build tools, and a Windows SDK. Windows 10/11 normally includes the WebView2 runtime.

```powershell
rustup default stable-x86_64-pc-windows-msvc
npm install
npm run tauri:dev
```

To compile the Windows app and create installer bundles:

```powershell
npm run tauri:build
```

The executable is written under `src-tauri/target/release/`. Windows MSI and NSIS installers are placed in `src-tauri/target/release/bundle/`. Users need to install Ollama and download models separately. Python modules require the Python launcher (`py.exe`) to be installed.

## Validation

```powershell
npm run build
npm run lint
```
