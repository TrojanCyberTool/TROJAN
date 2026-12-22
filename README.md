# TROJAN

TROJAN is a Windows desktop workspace for local system monitoring, practical developer utilities, and AI-assisted project drafting. It combines a React and TypeScript interface with native Windows capabilities powered by Tauri and Rust.

> **Early release — v0.1.** Some navigation entries are planned placeholders, not active tools. Review commands and generated files before approving them.

## Features

### Overview and system tools

- **Overview** — live CPU and memory readings, process count, uptime, host details, and a CPU/disk-usage chart that animates from zero at launch. Readings come from the local system monitor; browser preview mode does not fabricate desktop metrics.
- **System Monitor** — aggregate host health and memory usage.
- **Process Explorer** — read-only process listing with CPU, memory, process ID, and executable name.
- **File Inspector** — calculate a SHA-256 hash for one file selected by the user.
- **Dependency Auditor** — review npm dependency declarations against a lockfile offline; it makes no CVE claims.
- **Network Tools** — view network interfaces and aggregate byte counters.
- **Taskbar** — inspect visible, titled windows for the current user and request a normal close after confirmation. It does not force-terminate processes.

### Developer workspaces

- **Terminal** — run a PowerShell command after reviewing and confirming it. Commands execute as the signed-in Windows user, in a separate process, with execution and output limits.
- **Code Playground** — run JavaScript in a temporary Web Worker after confirmation. Network APIs and TROJAN native commands are disabled; execution is limited to 10 seconds.
- **API Playground** — send one manually configured HTTPS request at a time. Redirects and cookies are disabled, request data is not saved, and normal browser CORS rules apply.
- **Database Studio** — inspect PostgreSQL/MySQL table names and run one SQL statement at a time after confirmation. Connections and query execution have time limits; credentials stay in memory and results are capped.
- **My Modules** — import, write, and save JavaScript or Python modules, then run them manually after confirmation. Classic JavaScript modules use a time-limited Web Worker; ES module imports are not supported. Python requires the Windows `py.exe` launcher.
- **JSON Studio** — format and minify JSON, validate syntax, browse a searchable tree, compare documents, open local files, copy content, and export JSON.
- **Projects** — browse project drafts explicitly approved and saved to TROJAN's application-data directory.
- **Git Studio** — inspect a local repository's branch, working-tree changes, selected diffs, and recent commits; stage selected files, commit with a message, and push to the configured upstream after confirmation. Git Studio requires Git on PATH and never force-pushes.

### UnfilteredAI

UnfilteredAI supports:

- **Ollama** — connect to a loopback Ollama service, browse a curated starter catalogue, download models through Ollama with progress, select installed models, and chat locally. Custom Ollama model tags remain supported.
- **LocalAI model library** — import `.gguf` files from disk into TROJAN's local model folder, view their size and LocalAI model name, and remove imported copies. TROJAN writes a LocalAI model configuration beside each file; LocalAI or another compatible runner is still required to load and run the model.
- **LocalAI connection** — connect to an OpenAI-compatible LocalAI server on loopback HTTP and chat with its available models. TROJAN does not download model weights for you; import a model file first, then configure LocalAI to use the displayed TROJAN model directory.
- **OpenAI-compatible APIs** — configure an HTTPS API endpoint and browse its available models. HTTP is accepted only for loopback endpoints.
- **Project drafts** — ask a model to create a project draft, inspect every file, and explicitly approve saving it. TROJAN does not run generated projects.
- **Local chat history** — search, export, copy, and remove conversations.

Ollama and LocalAI are optional and installed separately. API keys are stored in Windows Credential Manager rather than browser storage. Prompts are sent only to the selected local service or API endpoint. Chat history and provider settings are stored unencrypted in the current TROJAN profile. TROJAN checks for signed updates when online and periodically afterward. In the Windows desktop app, users can install a verified update from the in-app notice; TROJAN downloads it, verifies its signature, installs it, and restarts. Browser preview mode continues to offer a manual installer download.

### Appearance and navigation

- **Theme settings** — choose an accent-color preset or custom color, dark/light/system appearance, surface contrast, and interface density. Settings are saved in the current browser profile.
- **Quick access and navigation** — move between workspaces, search navigation, and pin frequently used sections.

### Network, Kali, and privacy

- **Kali Tools** — detect installed WSL distributions and open an installed Kali distribution in a separate terminal after confirmation. TROJAN does not run Kali commands or install Kali for you.
- **Tor Browser** — check common Windows install locations and launch the separately installed Tor Browser after confirmation. TROJAN's own requests are not routed through Tor.
- **Phishing Detector** — reserved navigation entry; not operational in this release.

## Planned and unavailable sections

The navigation includes future workspace placeholders such as Automation, Knowledge Base, Regex Lab, Encoder Lab, File Explorer, Phishing Detector, and other integrations. They are not operational in v0.1.

## Privacy and permissions

- TROJAN has no cloud backend. Network requests occur only when you use a configured local Ollama endpoint or API provider.
- Ollama connections, provider metadata, conversations, and theme settings are stored in browser profile storage. API keys are kept separately in Windows Credential Manager.
- Saved projects and script modules are stored in the user's TROJAN application-data directory.
- Database connection strings and API request details are not persisted by these workspaces.
- Tor Browser launches as an external browser only; TROJAN traffic and other applications remain on their normal network connections.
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

### Signed in-app updates

The Tauri updater requires a persistent signing key. Keep the private key at `%USERPROFILE%\.tauri\TROJAN-updater.key`, outside the repository and out of source control. The matching public key is embedded in `src-tauri/tauri.conf.json`; losing or replacing the private key prevents builds from updating installations signed with the original key.

To build a signed Windows release and generate `latest.json` for its GitHub Release, first use the signing key created for this app, keep `package.json` and `src-tauri/tauri.conf.json` on the same semantic version, then run:

```powershell
.\scripts\build-signed-release.ps1 -ReleaseTag beta0.1.2
```

Upload the generated `TROJAN_<version>_x64-setup.exe` and `latest.json` from `src-tauri/target/release/bundle/nsis/` to that GitHub Release. The app checks `latest.json` over HTTPS and verifies the installer signature before installing. The first updater-enabled release cannot update v0.1.1 in-app because that older build has no updater; users on v0.1.1 must install the first updater-enabled build manually once.

## Project checks

```powershell
npm run build
npm run lint
```
