<div align="center">
  <img src="public/assets/trojan-logo.png" alt="TROJAN horse logo" width="180">
  <h1>TROJAN</h1>
  <p><strong>Local-first security intelligence and system tools for your desktop.</strong></p>
  <img src="public/assets/trojan-mane.png" alt="TROJAN red mane artwork" width="420">
</div>

TROJAN is a desktop application for inspecting local system information, running tools you choose, and working with locally hosted AI models. It is built with React, Vite, and Tauri. TROJAN has no cloud backend; desktop capabilities run on your computer.

> **Beta software:** TROJAN is under active development. Review each action and file before approving it, especially scripts, terminal commands, and generated project drafts.

## What you can do

### Monitor your computer

The Overview page displays live, read-only host information in the desktop app, including CPU and memory usage, process count, uptime, host name, and operating system. TROJAN does not invent or simulate native system readings. The browser preview cannot access these operating-system details.

### Use built-in tools and your own modules

The Modules page includes five local tools:

- **System Monitor** — view aggregate system readings.
- **Process Explorer** — inspect process information in read-only mode.
- **File Inspector** — calculate a SHA-256 hash for a file you select.
- **Dependency Auditor** — review npm dependency information offline.
- **Network Overview** — view aggregate network counters.

You can also import, write, and save JavaScript or Python modules, then run them manually. Classic JavaScript modules run in a time-limited Web Worker; modules that use ES module imports are not supported by that runner. Python modules require the Windows Python launcher (`py.exe`) and run with the permissions of your Windows account. TROJAN asks you to confirm before running a module.

### Run a PowerShell command

The Terminal page lets you enter a PowerShell command, review it, and confirm before execution. Each confirmed command runs as your Windows user in a separate process, with execution-time and output limits. PowerShell can still access or change resources that your account is allowed to use.

### Work with local AI

The AI Workbench connects to an Ollama service on your computer. You can chat with models you have installed locally and ask TROJAN to draft project files. Drafts are validated and shown for review before you approve saving them; TROJAN does not execute generated projects.

Ollama and its models are optional and must be installed separately. TROJAN accepts loopback Ollama endpoints only. Prompts are sent to the local Ollama service you select; system metrics are not sent automatically.

### Browse saved projects and visible windows

- **Projects** lists approved project files saved in TROJAN's application-data directory.
- **Taskbar** lists visible, titled windows belonging to your user account. After confirmation, TROJAN requests a normal close. It does not force-terminate processes or close background services.

## Images

The logo and artwork below are included in the repository:

<div align="center">
  <img src="public/assets/trojan-silhouette.png" alt="TROJAN horse silhouette" width="220">
</div>

## Get TROJAN

Visit [GitHub Releases](https://github.com/TrojanCyberTool/TROJAN/releases) for published builds. Download an installer only if a release for your platform is available, and review the release notes before installing.

## Try the browser preview

The browser version is useful for previewing the interface, but it does not have access to native host telemetry, process enumeration, network counters, or desktop project storage. TROJAN marks desktop-only features as unavailable rather than showing fabricated data.

To run the browser preview from a local checkout, use Node.js and npm:

```powershell
npm install
npm run dev
```

Open the local address printed by Vite. To create a production browser build, run:

```powershell
npm run build
```

## Data, privacy, and permissions

- TROJAN has no cloud backend. AI prompts go only to the loopback Ollama service you select.
- Ollama connection settings and chat history are stored unencrypted in the current browser profile.
- Project files and saved script modules are stored unencrypted in TROJAN's per-user application-data directory.
- Script modules and terminal commands run only after you select and confirm them. They run with the permissions of your Windows account.
- Generated project drafts are saved only after you review and approve them. They are never run automatically.
- TROJAN leaves old records from the retired Investigations page untouched in browser storage under `trojan.investigations.v1`; the current app does not display or delete those records.

## Project checks

The repository includes these validation commands:

```powershell
npm run build
npm run lint
```

## Artwork

The TROJAN logo, mane, and silhouette artwork are in [`public/assets`](public/assets).
