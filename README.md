# TROJAN

TROJAN is a Windows desktop workspace for local system monitoring, practical developer utilities, and AI-assisted project drafting. It combines a React and TypeScript interface with native Windows capabilities powered by Tauri and Rust.

> **Early release — v0.1.** Some navigation entries are planned placeholders, not active tools. Review commands and generated files before approving them.

## Features

### Overview and system tools

- **Overview** — live CPU and memory readings, process count, uptime, host details, and a CPU history chart. Readings come from the local system monitor; browser preview mode does not fabricate desktop metrics.
- **System Monitor** — aggregate host health and memory usage.
- **Process Explorer** — read-only process listing with CPU, memory, process ID, and executable name.
- **File Inspector** — calculate a SHA-256 hash for one file selected by the user.
- **Dependency Auditor** — review npm dependency declarations against a lockfile offline; it makes no CVE claims.
- **Network Tools** — view network interfaces and aggregate byte counters.
- **Taskbar** — inspect visible, titled windows for the current user and request a normal close after confirmation. It does not force-terminate processes.

### Developer workspaces

- **Terminal** — run a PowerShell command after reviewing and confirming it. Commands execute as the signed-in Windows user, in a separate process, with execution and output limits.
- **My Modules** — import, write, and save JavaScript or Python modules, then run them manually after confirmation. Classic JavaScript modules use a time-limited Web Worker; ES module imports are not supported. Python requires the Windows `py.exe` launcher.
- **JSON Studio** — format and minify JSON, validate syntax, browse a searchable tree, compare documents, open local files, copy content, and export JSON.
- **Projects** — browse project drafts explicitly approved and saved to TROJAN's application-data directory.

### UnfilteredAI

UnfilteredAI supports:

- **Ollama** — connect to a loopback Ollama service, list installed models, download models through Ollama, and chat locally.
- **LocalAI model library** — import `.gguf` files from disk into TROJAN's local model folder, view their size and LocalAI model name, and remove imported copies. TROJAN writes a LocalAI model configuration beside each file; LocalAI or another compatible runner is still required to load and run the model.
- **LocalAI connection** — connect to an OpenAI-compatible LocalAI server on loopback HTTP and chat with its available models. TROJAN does not download model weights for you; import a model file first, then configure LocalAI to use the displayed TROJAN model directory.
- **OpenAI-compatible APIs** — configure an HTTPS API endpoint and browse its available models. HTTP is accepted only for loopback endpoints.
- **Project drafts** — ask a model to create a project draft, inspect every file, and explicitly approve saving it. TROJAN does not run generated projects.
- **Local chat history** — search, export, copy, and remove conversations.

Ollama and LocalAI are optional and installed separately. API keys are stored in Windows Credential Manager rather than browser storage. Prompts are sent only to the selected local service or API endpoint. Chat history and provider settings are stored unencrypted in the current TROJAN profile. TROJAN checks GitHub Releases when online and periodically afterward; it offers a Windows installer download but never installs updates automatically.

### Appearance and navigation

- **Theme settings** — choose an accent-color preset or custom color, dark/light/system appearance, surface contrast, and interface density. Settings are saved in the current browser profile.
- **Quick access and navigation** — move between workspaces, search navigation, and pin frequently used sections.

## Planned and unavailable sections

The navigation includes future workspace placeholders such as Automation, Knowledge Base, Code Playground, API Playground, Database Studio, Git Studio, Regex Lab, Encoder Lab, File Explorer, Security Toolkit, and other integrations. They are not operational in v0.1.

**Kali Tools is planned only.** TROJAN does not configure a Kali environment or execute Kali commands or tools.

## Privacy and permissions

- TROJAN has no cloud backend. Network requests occur only when you use a configured local Ollama endpoint or API provider.
- Ollama connections, provider metadata, conversations, and theme settings are stored in browser profile storage. API keys are kept separately in Windows Credential Manager.
- Saved projects and script modules are stored in the user's TROJAN application-data directory.
- Terminal commands and modules run only after user confirmation and with the Windows account's permissions.
- Generated project drafts are validated and shown for review before saving. TROJAN never executes them automatically.
- TROJAN leaves old records from the retired Investigations page untouched in browser storage under `trojan.investigations.v1`; the current app neither displays nor deletes those records.

## Install or build

Download available Windows installers from [GitHub Releases](https://github.com/TrojanCyberTool/TROJAN/releases). Review release notes before installing.

To run a local browser preview or build the frontend, install Node.js and npm, then run:

```powershell
npm install
npm run dev
```

Open the local address printed by Vite. Browser preview mode cannot access Windows telemetry, process enumeration, network counters, Credential Manager, or desktop project storage.

Create a production frontend build with:

```powershell
npm run build
```

Create the Windows desktop installer with the Tauri CLI and Rust toolchain installed:

```powershell
npm run tauri:build
```

## Project checks

```powershell
npm run build
npm run lint
```
