'use strict';

const vscode = require('vscode');

class ProfilePanel {
    /** @type {ProfilePanel | undefined} */
    static currentPanel = undefined;

    static createOrShow(context, profileManager) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : vscode.ViewColumn.One;

        if (ProfilePanel.currentPanel) {
            ProfilePanel.currentPanel._panel.reveal(column);
            ProfilePanel.currentPanel._refresh(profileManager);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'devAnywhere',
            '⚡ DevAnywhere Hub',
            column,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [context.extensionUri]
            }
        );

        ProfilePanel.currentPanel = new ProfilePanel(panel, context, profileManager);
    }

    static postMessage(message) {
        ProfilePanel.currentPanel?._panel.webview.postMessage(message);
    }

    static refresh(context, profileManager) {
        ProfilePanel.currentPanel?._refresh(profileManager);
    }

    constructor(panel, context, profileManager) {
        this._panel = panel;
        this._context = context;
        this._disposables = [];

        this._refresh(profileManager);

        panel.onDidDispose(() => this.dispose(), null, this._disposables);

        panel.webview.onDidReceiveMessage(async (msg) => {
            switch (msg.command) {
                case 'downloadBundled': {
                    await profileManager.downloadBundledProfile(text =>
                        panel.webview.postMessage({ command: 'log', text })
                    );
                    this._refresh(profileManager);
                    break;
                }
                case 'downloadRemote': {
                    await profileManager.downloadRemoteProfile(msg.url, msg.name, text =>
                        panel.webview.postMessage({ command: 'log', text })
                    );
                    this._refresh(profileManager);
                    break;
                }
                case 'deleteProfile': {
                    // Show native VS Code confirmation dialog (confirm() is blocked in webviews)
                    const pick = await vscode.window.showWarningMessage(
                        `Permanently delete "${msg.name}"? This bypasses the Recycle Bin/Trash and cannot be undone.`,
                        { modal: true },
                        'Yes, Delete Permanently'
                    );
                    if (pick !== 'Yes, Delete Permanently') {
                        panel.webview.postMessage({ command: 'log', text: '⚠️ Delete cancelled.' });
                        break;
                    }
                    await profileManager.deleteProfile(msg.name, text =>
                        panel.webview.postMessage({ command: 'log', text })
                    );
                    this._refresh(profileManager);
                    break;
                }
                case 'openFile': {
                    try {
                        const uri = vscode.Uri.file(msg.path);
                        await vscode.commands.executeCommand('vscode.open', uri);
                        panel.webview.postMessage({ command: 'log', text: `👁️ Opened: ${msg.name}` });
                    } catch (err) {
                        panel.webview.postMessage({ command: 'log', text: `❌ Failed to open file: ${err.message}` });
                    }
                    break;
                }
                case 'openFolder': {
                    try {
                        const tempDir = profileManager.getTempDir();
                        if (tempDir) {
                            const fs = require('fs');
                            // Create directory first if it doesn't exist
                            if (!fs.existsSync(tempDir)) {
                                fs.mkdirSync(tempDir, { recursive: true });
                            }
                            await vscode.env.openExternal(vscode.Uri.file(tempDir));
                            panel.webview.postMessage({ command: 'log', text: `📂 Opened portable_profile folder in file manager` });
                        } else {
                            panel.webview.postMessage({ command: 'log', text: `❌ No workspace open.` });
                        }
                    } catch (err) {
                        panel.webview.postMessage({ command: 'log', text: `❌ Failed to open folder: ${err.message}` });
                    }
                    break;
                }
                case 'refresh':
                    this._refresh(profileManager);
                    panel.webview.postMessage({ command: 'log', text: '🔄 File list refreshed.' });
                    break;
            }
        }, null, this._disposables);
    }

    _refresh(profileManager) {
        const workspaceName = vscode.workspace.name || 'No workspace open';
        const workspacePath = profileManager.getWorkspaceFolder() || '';
        const profilesList = profileManager.listProfiles();
        const hasWorkspace = !!workspacePath;

        this._panel.webview.html = buildHtml(workspaceName, workspacePath, profilesList, hasWorkspace);
    }

    dispose() {
        ProfilePanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) {
            this._disposables.pop()?.dispose();
        }
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  HTML builder — uses JSON data attributes to avoid quoting bugs
// ─────────────────────────────────────────────────────────────────────────────
function buildHtml(workspaceName, workspacePath, profiles, hasWorkspace) {

    // Build the profile list using JSON data attributes (safe from quote escaping bugs)
    const listHtml = profiles.length > 0
        ? profiles.map(p => {
            // Encode data as JSON strings in data attributes — fully safe
            const dataName = JSON.stringify(p.name);
            const dataPath = JSON.stringify(p.path);
            return `
        <div class="profile-item">
            <div class="profile-icon">📄</div>
            <div class="profile-details">
                <span class="profile-name">${esc(p.name)}</span>
                <span class="profile-meta">${esc(p.size)} &nbsp;·&nbsp; Modified: ${esc(p.mtime)}</span>
            </div>
            <div class="profile-actions">
                <button class="btn btn-icon btn-view" data-name=${dataName} data-path=${dataPath} title="Open in VS Code Editor">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 3C4.5 3 1.5 5.5 0 8c1.5 2.5 4.5 5 8 5s6.5-2.5 8-5c-1.5-2.5-4.5-5-8-5zm0 8.5A3.5 3.5 0 1 1 8 4.5a3.5 3.5 0 0 1 0 7zm0-5.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>
                    View
                </button>
                <button class="btn btn-icon btn-danger" data-name=${dataName} title="Delete Permanently (Bypasses Trash)">
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/><path fill-rule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1 0-2h3.75l.75-1h3.5l.75 1H14.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118z"/></svg>
                    Delete
                </button>
            </div>
        </div>`;
        }).join('')
        : `<div class="empty-state">
            <div class="empty-icon">📭</div>
            <p>No profile files in <code>portable_profile/</code> yet.</p>
            <p class="empty-sub">Click "Download Bundled Profile" to get started.</p>
           </div>`;

    return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'unsafe-inline'; img-src data:;">
<title>DevAnywhere Hub</title>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet">
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --bg:           #080b12;
    --glass-bg:     rgba(15, 20, 32, 0.85);
    --glass-border: rgba(255, 255, 255, 0.07);
    --surface:      rgba(22, 28, 45, 0.6);
    --surface2:     rgba(30, 38, 60, 0.4);

    --accent:       #4f8cff;
    --accent-glow:  rgba(79, 140, 255, 0.35);
    --accent2:      #6366f1;
    --green:        #34d399;
    --green-glow:   rgba(52, 211, 153, 0.25);
    --red:          #f87171;
    --red-glow:     rgba(248, 113, 113, 0.3);
    --yellow:       #fbbf24;

    --text:         #e2e8f0;
    --muted:        #64748b;
    --muted2:       #94a3b8;

    --radius-xl:    20px;
    --radius-lg:    14px;
    --radius-md:    10px;
    --radius-sm:    6px;
    --ease:         cubic-bezier(0.4, 0, 0.2, 1);
  }

  html { scroll-behavior: smooth; }

  body {
    background: var(--bg);
    color: var(--text);
    font-family: 'Inter', system-ui, sans-serif;
    font-size: 13.5px;
    line-height: 1.6;
    padding: 28px 22px 60px;
    background-image:
      radial-gradient(ellipse 60% 40% at 15% 10%, rgba(79,140,255,0.07) 0%, transparent 60%),
      radial-gradient(ellipse 50% 50% at 85% 90%, rgba(99,102,241,0.06) 0%, transparent 60%);
    min-height: 100vh;
  }

  .container { max-width: 920px; margin: 0 auto; }

  /* ── Header ─────────────────────────────────────────────────── */
  .header {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 20px 24px;
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-xl);
    backdrop-filter: blur(20px);
    margin-bottom: 22px;
    box-shadow: 0 4px 30px rgba(0,0,0,0.3), inset 0 1px 0 rgba(255,255,255,0.04);
  }
  .header-logo {
    width: 44px; height: 44px;
    background: linear-gradient(135deg, var(--accent), var(--accent2));
    border-radius: 12px;
    display: flex; align-items: center; justify-content: center;
    font-size: 22px;
    box-shadow: 0 4px 16px var(--accent-glow);
    flex-shrink: 0;
    animation: logoPulse 4s ease-in-out infinite;
  }
  @keyframes logoPulse {
    0%,100% { box-shadow: 0 4px 16px var(--accent-glow); }
    50% { box-shadow: 0 4px 28px rgba(79,140,255,0.55); }
  }
  .header-text h1 {
    font-family: 'Outfit', sans-serif;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.4px;
    color: #fff;
    line-height: 1.2;
  }
  .header-text p { color: var(--muted2); font-size: 12px; margin-top: 2px; }

  .ws-info {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ws-badge {
    padding: 5px 12px;
    border-radius: 20px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.2px;
    white-space: nowrap;
  }
  .ws-badge.connected {
    background: rgba(52,211,153,0.1);
    color: var(--green);
    border: 1px solid rgba(52,211,153,0.2);
  }
  .ws-badge.offline {
    background: rgba(248,113,113,0.1);
    color: var(--red);
    border: 1px solid rgba(248,113,113,0.2);
  }

  /* ── Alert ─────────────────────────────────────────────────── */
  .alert {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    padding: 14px 18px;
    border-radius: var(--radius-lg);
    margin-bottom: 22px;
    animation: slideIn 0.3s var(--ease);
  }
  .alert-warn {
    background: rgba(251,191,36,0.08);
    border: 1px solid rgba(251,191,36,0.2);
  }
  .alert-icon { font-size: 20px; flex-shrink: 0; margin-top: 1px; }
  .alert-title { font-weight: 600; color: var(--yellow); font-size: 13.5px; }
  .alert-body { color: var(--muted2); font-size: 12.5px; margin-top: 3px; }
  @keyframes slideIn {
    from { opacity: 0; transform: translateY(-8px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  /* ── Grid ───────────────────────────────────────────────────── */
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
  }
  .span-2 { grid-column: span 2; }
  @media (max-width: 700px) {
    .grid { grid-template-columns: 1fr; }
    .span-2 { grid-column: span 1; }
  }

  /* ── Cards ──────────────────────────────────────────────────── */
  .card {
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-lg);
    backdrop-filter: blur(16px);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: 0 4px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.03);
    transition: border-color 0.2s var(--ease), box-shadow 0.2s var(--ease);
  }
  .card:hover {
    border-color: rgba(255,255,255,0.11);
    box-shadow: 0 8px 32px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.04);
  }
  .card-header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 15px 20px;
    border-bottom: 1px solid var(--glass-border);
    background: rgba(255,255,255,0.015);
  }
  .card-icon { font-size: 17px; }
  .card-title {
    font-family: 'Outfit', sans-serif;
    font-size: 14px;
    font-weight: 600;
    color: #f0f4ff;
    flex: 1;
  }
  .card-body { padding: 18px 20px; flex: 1; }

  /* ── Sections inside card ──────────────────────────────────── */
  .section {
    background: var(--surface2);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    margin-bottom: 14px;
  }
  .section:last-child { margin-bottom: 0; }
  .section-title {
    font-size: 12.5px;
    font-weight: 600;
    color: #c4cce0;
    margin-bottom: 4px;
  }
  .section-desc {
    font-size: 12px;
    color: var(--muted2);
    margin-bottom: 12px;
    line-height: 1.5;
  }

  /* ── Inputs ─────────────────────────────────────────────────── */
  .form-group { margin-bottom: 12px; }
  .form-label {
    display: block;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted2);
    text-transform: uppercase;
    letter-spacing: 0.6px;
    margin-bottom: 6px;
  }
  .input-text {
    width: 100%;
    background: rgba(0,0,0,0.25);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: var(--radius-sm);
    padding: 9px 12px;
    color: #e2e8f0;
    font-family: 'Inter', sans-serif;
    font-size: 12.5px;
    transition: border-color 0.2s var(--ease), box-shadow 0.2s var(--ease);
  }
  .input-text::placeholder { color: var(--muted); }
  .input-text:focus {
    border-color: var(--accent);
    outline: none;
    box-shadow: 0 0 0 3px rgba(79,140,255,0.2);
  }
  .input-text:disabled { opacity: 0.4; cursor: not-allowed; }

  /* ── Buttons ─────────────────────────────────────────────────── */
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 9px 18px;
    border-radius: var(--radius-md);
    font-family: 'Outfit', sans-serif;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    border: none;
    transition: all 0.2s var(--ease);
    white-space: nowrap;
  }
  .btn:hover { transform: translateY(-1px); }
  .btn:active { transform: scale(0.97) translateY(0); }
  .btn:disabled { opacity: 0.35; cursor: not-allowed; transform: none !important; }

  .btn-full { width: 100%; }

  .btn-primary {
    background: linear-gradient(135deg, var(--accent), var(--accent2));
    color: #fff;
    box-shadow: 0 3px 12px var(--accent-glow);
  }
  .btn-primary:hover:not(:disabled) { box-shadow: 0 5px 20px rgba(79,140,255,0.5); }

  .btn-ghost {
    background: rgba(255,255,255,0.06);
    color: var(--muted2);
    border: 1px solid var(--glass-border);
  }
  .btn-ghost:hover:not(:disabled) { background: rgba(255,255,255,0.1); color: var(--text); }

  .btn-icon {
    padding: 6px 12px;
    font-size: 12px;
    border-radius: var(--radius-sm);
  }
  .btn-view {
    background: rgba(79,140,255,0.1);
    color: var(--accent);
    border: 1px solid rgba(79,140,255,0.2);
  }
  .btn-view:hover:not(:disabled) { background: rgba(79,140,255,0.2); }

  .btn-danger {
    background: rgba(248,113,113,0.1);
    color: var(--red);
    border: 1px solid rgba(248,113,113,0.2);
  }
  .btn-danger:hover:not(:disabled) {
    background: var(--red);
    color: #fff;
    box-shadow: 0 3px 12px var(--red-glow);
  }

  /* ── Guide Steps ─────────────────────────────────────────────── */
  .steps { display: flex; flex-direction: column; gap: 10px; }
  .step {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 12px 14px;
    background: var(--surface2);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-md);
    transition: border-color 0.2s var(--ease), background 0.2s var(--ease);
  }
  .step:hover { background: rgba(79,140,255,0.05); border-color: rgba(79,140,255,0.15); }
  .step-num {
    width: 22px; height: 22px;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--accent), var(--accent2));
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
    margin-top: 1px;
    box-shadow: 0 2px 8px var(--accent-glow);
  }
  .step-title { font-size: 13px; font-weight: 600; color: #e0e8ff; margin-bottom: 2px; }
  .step-desc { font-size: 12px; color: var(--muted2); }
  code {
    background: rgba(79,140,255,0.12);
    color: #a5c8ff;
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 11.5px;
    font-family: 'SF Mono', Consolas, monospace;
  }

  /* ── Profile List ─────────────────────────────────────────────── */
  .profile-list { display: flex; flex-direction: column; gap: 10px; }

  .profile-item {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 13px 16px;
    background: var(--surface2);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-md);
    transition: all 0.2s var(--ease);
  }
  .profile-item:hover {
    border-color: rgba(255,255,255,0.12);
    background: rgba(30,38,60,0.7);
  }
  .profile-icon { font-size: 20px; flex-shrink: 0; }
  .profile-details { flex: 1; min-width: 0; }
  .profile-name {
    font-weight: 600;
    color: #dde6ff;
    font-size: 13.5px;
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .profile-meta { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .profile-actions { display: flex; gap: 8px; flex-shrink: 0; }

  .empty-state {
    text-align: center;
    padding: 36px 20px;
    color: var(--muted2);
    border: 1px dashed rgba(255,255,255,0.07);
    border-radius: var(--radius-md);
    background: rgba(0,0,0,0.1);
  }
  .empty-icon { font-size: 32px; margin-bottom: 10px; }
  .empty-state p { font-size: 13px; }
  .empty-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }

  /* ── Terminal Log ─────────────────────────────────────────────── */
  .terminal-wrap {
    background: #03050b;
    border: 1px solid rgba(255,255,255,0.06);
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: inset 0 2px 10px rgba(0,0,0,0.6);
  }
  .terminal-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 9px 14px;
    background: rgba(255,255,255,0.02);
    border-bottom: 1px solid rgba(255,255,255,0.04);
  }
  .tdot { width: 11px; height: 11px; border-radius: 50%; }
  .tdot-r { background: #ff5f57; }
  .tdot-y { background: #febc2e; }
  .tdot-g { background: #28c840; }
  .terminal-label {
    margin-left: 8px;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.6px;
  }
  .log-box {
    padding: 12px 16px;
    font-family: 'SF Mono', 'Cascadia Code', Consolas, monospace;
    font-size: 12px;
    line-height: 1.85;
    min-height: 70px;
    max-height: 220px;
    overflow-y: auto;
    color: #cdd6f4;
    white-space: pre-wrap;
    word-break: break-all;
  }
  .log-box:empty::before {
    content: '▸ System ready. Waiting for action...';
    color: var(--muted);
    font-style: italic;
  }
  .log-ok   { color: #a6e3a1; }
  .log-err  { color: #f38ba8; }
  .log-warn { color: #f9e2af; }
  .log-info { color: #89b4fa; }
  .log-dim  { color: #6c7086; }

  /* ── Header action bar ──────────────────────────────────────── */
  .header-actions { display: flex; gap: 8px; }

  /* ── Spinner ─────────────────────────────────────────────────── */
  .spinner {
    display: inline-block;
    width: 13px; height: 13px;
    border: 2px solid rgba(255,255,255,0.2);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.55s linear infinite;
    flex-shrink: 0;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="container">

  <!-- ── Header ── -->
  <div class="header">
    <div class="header-logo">⚡</div>
    <div class="header-text">
      <h1>Portable Profile Hub</h1>
      <p>Download VS Code profiles to your workspace · wipe them permanently when done</p>
    </div>
    <div class="ws-info">
      <span class="ws-badge ${hasWorkspace ? 'connected' : 'offline'}">
        ${hasWorkspace ? '● ' + esc(workspaceName) : '○ No Workspace'}
      </span>
    </div>
  </div>

  <!-- ── Alert: No Workspace ── -->
  ${!hasWorkspace ? `
  <div class="alert alert-warn">
    <div class="alert-icon">⚠️</div>
    <div>
      <div class="alert-title">No workspace folder open</div>
      <div class="alert-body">Open a folder in VS Code first (<code>File → Open Folder</code>), then use the extension to download profiles into it.</div>
    </div>
  </div>` : ''}

  <div class="grid">

    <!-- ── Card: Download ── -->
    <div class="card">
      <div class="card-header">
        <span class="card-icon">📥</span>
        <span class="card-title">Download Profiles</span>
      </div>
      <div class="card-body">

        <!-- Bundled -->
        <div class="section">
          <div class="section-title">⚡ Bundled Profile</div>
          <div class="section-desc">Copy the pre-packaged profile from this extension into your workspace <code>portable_profile</code> folder.</div>
          <button class="btn btn-primary btn-full" id="btnBundled" ${!hasWorkspace ? 'disabled' : ''}>
            <span id="spBundled" class="spinner hidden"></span>
            Download Bundled Profile
          </button>
        </div>

        <!-- Remote -->
        <div class="section">
          <div class="section-title">🌐 Remote URL Profile</div>
          <div class="section-desc">Paste any public <code>.code-profile</code> or <code>.json</code> URL (e.g. raw GitHub Gist) to download it.</div>
          <div class="form-group">
            <label class="form-label" for="remoteUrl">Profile URL</label>
            <input type="url" id="remoteUrl" class="input-text" placeholder="https://gist.githubusercontent.com/…/profile.json" ${!hasWorkspace ? 'disabled' : ''}>
          </div>
          <div class="form-group">
            <label class="form-label" for="remoteName">Save as (optional)</label>
            <input type="text" id="remoteName" class="input-text" placeholder="my-profile.code-profile" ${!hasWorkspace ? 'disabled' : ''}>
          </div>
          <button class="btn btn-ghost btn-full" id="btnRemote" ${!hasWorkspace ? 'disabled' : ''}>
            <span id="spRemote" class="spinner hidden"></span>
            Download from URL
          </button>
        </div>

      </div>
    </div>

    <!-- ── Card: Guide ── -->
    <div class="card">
      <div class="card-header">
        <span class="card-icon">📖</span>
        <span class="card-title">How to Apply the Profile</span>
      </div>
      <div class="card-body">
        <div class="steps">

          <div class="step">
            <div class="step-num">1</div>
            <div>
              <div class="step-title">Download the Profile</div>
              <div class="step-desc">Click "Download Bundled Profile" — the file will land in <code>portable_profile/</code> in your workspace.</div>
            </div>
          </div>

          <div class="step">
            <div class="step-num">2</div>
            <div>
              <div class="step-title">Open Command Palette</div>
              <div class="step-desc">Press <code>Ctrl+Shift+P</code> (or <code>Cmd+Shift+P</code> on macOS).</div>
            </div>
          </div>

          <div class="step">
            <div class="step-num">3</div>
            <div>
              <div class="step-title">Run "Import Profile"</div>
              <div class="step-desc">Type and select <code>Profiles: Import Profile...</code> from the list.</div>
            </div>
          </div>

          <div class="step">
            <div class="step-num">4</div>
            <div>
              <div class="step-title">Select the Downloaded File</div>
              <div class="step-desc">Choose <code>Select File</code>, navigate to <code>portable_profile/</code> in your workspace, and pick the file.</div>
            </div>
          </div>

          <div class="step">
            <div class="step-num">5</div>
            <div>
              <div class="step-title">Delete the File When Done</div>
              <div class="step-desc">Use the "Delete" button below to permanently wipe the file — it will <strong>not</strong> go to the Trash.</div>
            </div>
          </div>

        </div>
      </div>
    </div>

    <!-- ── Card: File Explorer ── -->
    <div class="card span-2">
      <div class="card-header">
        <span class="card-icon">📂</span>
        <span class="card-title">Files in <code>portable_profile/</code></span>
        <div class="header-actions">
          ${hasWorkspace ? `
          <button class="btn btn-ghost btn-icon" id="btnReveal" title="Open folder in Finder / Explorer">📂 Reveal</button>
          <button class="btn btn-ghost btn-icon" id="btnRefresh" title="Refresh list">⟳ Refresh</button>
          ` : ''}
        </div>
      </div>
      <div class="card-body">
        <div class="profile-list" id="profileList">
          ${listHtml}
        </div>
      </div>
    </div>

    <!-- ── Card: Activity Log ── -->
    <div class="card span-2">
      <div class="card-header">
        <span class="card-icon">📋</span>
        <span class="card-title">Activity Log</span>
        <div class="header-actions">
          <button class="btn btn-ghost btn-icon" id="btnClearLog">Clear</button>
        </div>
      </div>
      <div class="card-body" style="padding:14px">
        <div class="terminal-wrap">
          <div class="terminal-bar">
            <div class="tdot tdot-r"></div>
            <div class="tdot tdot-y"></div>
            <div class="tdot tdot-g"></div>
            <span class="terminal-label">Profile Terminal</span>
          </div>
          <div class="log-box" id="logBox"></div>
        </div>
      </div>
    </div>

  </div><!-- /grid -->
</div><!-- /container -->

<script>
(function() {
  const vscode = acquireVsCodeApi();

  // ── Message from extension host ────────────────────────────────
  window.addEventListener('message', e => {
    const msg = e.data;
    if (msg.command === 'log') appendLog(msg.text);
  });

  // ── Log helpers ────────────────────────────────────────────────
  function appendLog(text) {
    const box = document.getElementById('logBox');
    if (!box) return;
    const line = document.createElement('div');
    line.className = classify(text);
    line.textContent = text;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }

  function classify(t) {
    if (/✅|success|complete|copied|deleted|wiped|opened/i.test(t)) return 'log-ok';
    if (/❌|error|failed|fail/i.test(t))  return 'log-err';
    if (/⚠️|warn|cancel/i.test(t))        return 'log-warn';
    if (/📦|📁|🌐|🔄|📂|↓/u.test(t))    return 'log-info';
    return 'log-dim';
  }

  // ── Download Bundled ───────────────────────────────────────────
  const btnBundled = document.getElementById('btnBundled');
  if (btnBundled) {
    btnBundled.addEventListener('click', () => {
      setLoading('bundled', true);
      appendLog('📦 Starting bundled profile download...');
      vscode.postMessage({ command: 'downloadBundled' });
    });
  }

  // ── Download Remote ────────────────────────────────────────────
  const btnRemote = document.getElementById('btnRemote');
  if (btnRemote) {
    btnRemote.addEventListener('click', () => {
      const url  = document.getElementById('remoteUrl')?.value?.trim() || '';
      const name = document.getElementById('remoteName')?.value?.trim() || '';
      if (!url) { appendLog('❌ URL is required.'); return; }
      if (!/^https?:\\/\\//i.test(url)) { appendLog('❌ URL must start with http:// or https://'); return; }
      setLoading('remote', true);
      appendLog('🌐 Downloading from: ' + url);
      vscode.postMessage({ command: 'downloadRemote', url, name });
    });
  }

  // ── Delete (event delegation on profile list) ──────────────────
  // Using event delegation so dynamically injected buttons also work.
  document.addEventListener('click', e => {
    const delBtn = e.target.closest('.btn-danger[data-name]');
    if (delBtn) {
      const name = delBtn.dataset.name;
      appendLog('🗑️ Requesting permanent delete: ' + name);
      // Native confirm() is blocked in webviews — extension host shows dialog
      vscode.postMessage({ command: 'deleteProfile', name });
      return;
    }

    const viewBtn = e.target.closest('.btn-view[data-name]');
    if (viewBtn) {
      const name = viewBtn.dataset.name;
      const path = viewBtn.dataset.path;
      vscode.postMessage({ command: 'openFile', name, path });
      return;
    }
  });

  // ── Reveal folder ──────────────────────────────────────────────
  const btnReveal = document.getElementById('btnReveal');
  if (btnReveal) {
    btnReveal.addEventListener('click', () => {
      vscode.postMessage({ command: 'openFolder' });
    });
  }

  // ── Refresh ────────────────────────────────────────────────────
  const btnRefresh = document.getElementById('btnRefresh');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', () => {
      vscode.postMessage({ command: 'refresh' });
    });
  }

  // ── Clear log ──────────────────────────────────────────────────
  const btnClearLog = document.getElementById('btnClearLog');
  if (btnClearLog) {
    btnClearLog.addEventListener('click', () => {
      const box = document.getElementById('logBox');
      if (box) box.innerHTML = '';
    });
  }

  // ── Loading helpers ────────────────────────────────────────────
  function setLoading(which, on) {
    const map = {
      bundled: ['btnBundled', 'spBundled'],
      remote:  ['btnRemote',  'spRemote']
    };
    const [btnId, spId] = map[which] || [];
    if (!btnId) return;
    const btn = document.getElementById(btnId);
    const sp  = document.getElementById(spId);
    if (btn) btn.disabled = on;
    if (sp)  sp.classList.toggle('hidden', !on);
  }

  // Extension host reloads the entire webview HTML after operations,
  // so loading spinners reset automatically — no need to manually reset.
})();
</script>
</body>
</html>`;
}

// ─── Safe HTML escaper ────────────────────────────────────────────────────────
function esc(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

module.exports = { ProfilePanel };
