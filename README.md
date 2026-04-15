# Claude Context Monitor

> [Русская версия](README.ru.md)

VS Code extension that shows Claude Code session state directly in the status bar: active model, context window fill %, and rate limit bars for 5-hour and 7-day windows.

## What it does

- **Model + context fill** — `$(claude-clawd)  Sonnet  38% of 200K` with orange mascot icon
- **Rate limit bars** — `5h ████░ 35%` and `7d ██░░░ 12%` with color shift to dark red at ≥ 50%
- **Click to open Account & Usage** — inline panel with progress bars, plan name, email, "Resets in X" labels
- **Tooltips** — `Session (5hr)  —  35%  —  Resets in 2h`

## How it works

The extension reads two files written by Claude Code:

| File | What it contains |
|---|---|
| `~/.claude/active-vscode-session.json` | Active session: model, context tokens used/available |
| `~/.claude/usage-cache.json` | Rate limit utilization: 5-hour, 7-day, 7-day Sonnet |
| `~/.claude/.credentials.json` | Account info: email (from JWT), plan, subscription type |

To populate `active-vscode-session.json`, the extension can patch `extension.js` of the installed Claude Code extension (command: **Claude Context Monitor: Apply Session-Tracking Patch**). The patch intercepts the active session data that Claude Code already computes internally.

## Installation

1. Download the `.vsix` file from the [Releases](../../releases) page
2. In VS Code: `Extensions → ⋯ → Install from VSIX…`
3. Reload VS Code

Or install from the `local.claude-ctx-monitor-0.x.x-win32-x64` directory by copying it to your VS Code extensions folder.

## Session tracking patch

Context window fill % requires patching the Claude Code extension once:

1. Open the Command Palette (`Ctrl+Shift+P`)
2. Run **Claude Context Monitor: Apply Session-Tracking Patch**
3. Reload VS Code

The patch adds a small JSON write to Claude Code's session update path. It does not modify Claude Code's behavior in any other way. The patch is re-applied automatically if Claude Code is updated.

> **Note:** The patch modifies `extension.js` inside the installed Claude Code extension. It is not required for rate limit bars — those work from `usage-cache.json` without patching.

## Status

Early development. Tested on:
- Windows 10/11
- VS Code 1.93+, Cursor, VS Code Insiders
- Claude Code 2.1.x

Rate limit data is only available if you have an active Claude subscription (Max / Pro / Team / Enterprise).

## Limitations

- Session context data requires the patch (see above)
- Rate limit data comes from a local cache file written by Claude Code; may lag a few seconds
- Email display requires a valid OAuth token in `~/.claude/.credentials.json`
