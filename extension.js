const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const SESSIONS_DIR = path.join(CLAUDE_DIR, 'sessions');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const ACTIVE_SESSION_FILE = path.join(CLAUDE_DIR, 'active-vscode-session.json');
const USAGE_CACHE_FILE = path.join(CLAUDE_DIR, 'usage-cache.json');
const CREDENTIALS_FILE = path.join(CLAUDE_DIR, '.credentials.json');

// ============================================================================
// Account & Usage WebviewPanel
// ============================================================================

function readAccountInfo() {
    try {
        if (!fs.existsSync(CREDENTIALS_FILE)) return null;
        const creds = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8'));
        const oauth = creds?.claudeAiOauth;
        if (!oauth) return null;

        // Декодируем email из JWT access token (без верификации — только payload)
        let email = null;
        try {
            const parts = (oauth.accessToken || '').split('.');
            if (parts.length === 3) {
                const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
                email = payload.email || payload.sub || null;
            }
        } catch (_) {}

        const planLabels = { max: 'Claude Max', pro: 'Claude Pro', team: 'Claude Team', enterprise: 'Claude Enterprise' };
        return {
            email,
            plan: planLabels[oauth.subscriptionType] || oauth.subscriptionType || 'Unknown',
            subscriptionType: oauth.subscriptionType,
            rateLimitTier: oauth.rateLimitTier,
            organizationUuid: creds.organizationUuid || null,
        };
    } catch (_) { return null; }
}

function timeUntilLabel(isoString) {
    if (!isoString) return null;
    const ms = new Date(isoString) - Date.now();
    if (ms <= 0) return null;
    const totalMin = Math.round(ms / 60000);
    if (totalMin < 60) return `${totalMin}m`;
    const hours = Math.floor(totalMin / 60);
    if (hours < 24) return `${hours}h`;
    return `${Math.floor(hours / 24)}d`;
}

function buildAccountUsageHtml(account, rawData) {
    function usageBlock(label, entry) {
        if (!entry || entry.utilization == null) return '';
        const pct = Math.round(entry.utilization);
        const barColor = pct >= 80 ? '#e05555' : '#3b82f6';
        const resets = timeUntilLabel(entry.resetsAt);
        return `
        <div class="usage-block">
          <div class="usage-header">
            <span class="usage-label">${label}</span>
            <span class="usage-pct">${pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${Math.min(pct,100)}%;background:${barColor}"></div>
          </div>
          ${resets ? `<div class="resets-in">Resets in ${resets}</div>` : ''}
        </div>`;
    }

    const fh  = rawData?.fiveHour;
    const sd  = rawData?.sevenDay;
    const sds = rawData?.sevenDaySonnet;
    const email = account?.email || '';
    const org   = email ? `${email}'s Organization` : '';

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 13px;
    color: #1a1a1a;
    background: transparent;
  }
  .overlay {
    position: fixed; inset: 0;
    background: rgba(0,0,0,0.45);
    display: flex; align-items: center; justify-content: center;
  }
  .modal {
    background: #fff;
    border-radius: 10px;
    width: 420px;
    max-width: 92vw;
    box-shadow: 0 12px 40px rgba(0,0,0,0.25);
    overflow: hidden;
  }
  .header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 16px 20px 14px;
  }
  .header h2 { font-size: 15px; font-weight: 600; }
  .close-btn {
    background: none; border: none; cursor: pointer;
    color: #666; font-size: 20px; line-height: 1;
    padding: 0 4px; border-radius: 4px;
  }
  .close-btn:hover { background: #f0f0f0; color: #333; }
  .body { padding: 0 20px 20px; }
  .section-title {
    font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
    text-transform: uppercase; color: #888;
    margin: 16px 0 10px;
  }
  .info-row {
    display: flex; justify-content: space-between;
    padding: 5px 0;
    font-size: 13px;
  }
  .info-row .key { color: #888; }
  .info-row .val { color: #1a1a1a; text-align: right; max-width: 60%; word-break: break-all; }
  .usage-block { margin-bottom: 14px; }
  .usage-header {
    display: flex; justify-content: space-between;
    margin-bottom: 5px; font-size: 13px;
  }
  .usage-label { color: #1a1a1a; }
  .usage-pct { color: #1a1a1a; font-weight: 500; }
  .progress-track {
    height: 6px; border-radius: 3px;
    background: #e5e5e5; overflow: hidden;
  }
  .progress-fill { height: 100%; border-radius: 3px; transition: width 0.3s; }
  .resets-in { font-size: 11px; color: #888; margin-top: 3px; }
  .manage-link {
    display: block; margin-top: 18px;
    font-size: 13px; color: #1a73e8; text-decoration: none;
  }
  .manage-link:hover { text-decoration: underline; }
  .no-data { color: #888; font-style: italic; font-size: 12px; }
  hr { border: none; border-top: 1px solid #eee; margin: 4px 0; }
</style>
</head>
<body>
<div class="overlay" onclick="if(event.target===this)closePanel()">
<div class="modal">
  <div class="header">
    <h2>Account &amp; Usage</h2>
    <button class="close-btn" onclick="closePanel()">&#x2715;</button>
  </div>
  <div class="body">
    <div class="section-title">ACCOUNT</div>
    <div class="info-row"><span class="key">Auth method</span><span class="val">Claude AI</span></div>
    ${email ? `<div class="info-row"><span class="key">Email</span><span class="val">${email}</span></div>` : ''}
    ${org   ? `<div class="info-row"><span class="key">Organization</span><span class="val">${org}</span></div>` : ''}
    <div class="info-row"><span class="key">Plan</span><span class="val">${account?.plan || '…'}</span></div>

    <div class="section-title">USAGE</div>
    ${(fh || sd || sds)
        ? usageBlock('Session (5hr)', fh) + usageBlock('Weekly (7 day)', sd) + usageBlock('Weekly Sonnet', sds)
        : '<div class="no-data">Usage data unavailable</div>'
    }

    <a class="manage-link" href="#" onclick="openManage()">Manage usage on claude.ai</a>
  </div>
</div>
</div>
<script>
  const vscode = acquireVsCodeApi();
  function closePanel() { vscode.postMessage({ type: 'close' }); }
  function openManage() { vscode.postMessage({ type: 'openUrl', url: 'https://claude.ai/settings' }); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
</script>
</body>
</html>`;
}

function openAccountUsagePanel(context) {
    const account = readAccountInfo();
    let rawData = null;
    try {
        if (fs.existsSync(USAGE_CACHE_FILE)) {
            const r = JSON.parse(fs.readFileSync(USAGE_CACHE_FILE, 'utf8'));
            rawData = r?.data || null;
        }
    } catch (_) {}

    const panel = vscode.window.createWebviewPanel(
        'claudeAccountUsage',
        'Account & Usage',
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: false }
    );
    panel.webview.html = buildAccountUsageHtml(account, rawData);
    panel.webview.onDidReceiveMessage(msg => {
        if (msg.type === 'close') panel.dispose();
        if (msg.type === 'openUrl') vscode.env.openExternal(vscode.Uri.parse(msg.url));
    }, undefined, context.subscriptions);
}

// ============================================================================
// Патчинг extension.js Claude Code для отслеживания активной сессии
// ============================================================================

const PATCH_START = '/* --- session-tracking patch (ctx-monitor) --- */';
const PATCH_END = '/* --- end session-tracking --- */';
const MCP_PATCH_END = '/* --- end patch --- */';

// Маркер для usage-патча — вставляется прямо в код как комментарий,
// по нему определяется, применён ли патч (без /* --- start/end --- */ маркеров,
// т.к. usage-патч это surgical replacement, а не IIFE-инъекция).
const USAGE_PATCH_MARKER = '/*ctxMonUsage*/';

// Якоря для поиска позиции вставки.
// Пробуем по очереди, пока хотя бы один не сработает.
// Группы везде: 1=commsVar (Z), 2=extCtx (K), 3=vscodeMod (M4)
const ANCHOR_PATTERNS = [
    // v1: каноническое место — рядом onDidChangeConfiguration (comma expression)
    /subscriptions\.push\((\w+)\),(\w+)\.subscriptions\.push\((\w+)\.workspace\.onDidChangeConfiguration/,
    // v2: на случай если переключат на onDidChangeActiveTextEditor или другой window-event
    /subscriptions\.push\((\w+)\),(\w+)\.subscriptions\.push\((\w+)\.window\.onDidChange\w+/,
    // v3: любой workspace/window/commands — самый общий
    /subscriptions\.push\((\w+)\),(\w+)\.subscriptions\.push\((\w+)\.(?:workspace|window|commands)\./,
    // v4: после исправления MCP-патча (sergeimuravev) — K.subscriptions.push(Z) теперь
    // оканчивается на `;`, не `,`. Паттерн ищет через MCP end-маркер.
    // Группы: 1=commsVar(Z), 2=extCtx(K), 3=vscodeMod(M4)
    /subscriptions\.push\((\w+)\);\/\* --- MCP auto-reconnect patch --- \*\/[\s\S]*?\/\* --- end patch --- \*\/(\w+)\.subscriptions\.push\((\w+)\.workspace\.onDidChangeConfiguration/,
];

// Semantic discovery — fallback когда все anchor regex провалились.
// Находим имена переменных независимо по их API-использованию
// (API-имена вроде extensionUri, activeSessionId стабильны между версиями).
const EXT_CTX_RE = /(\w+)\.extensionUri/;
// allComms — свойство объекта-менеджера сессий (commsVar), достаточно уникально
const COMMS_VAR_RE = /(\w+)\.allComms/;
// showInformationMessage используется в dX4 через vscodeMod
const VSCODE_MOD_RE = /(\w+)\.window\.showInformationMessage/;

function jsEscape(s) { return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

function findClaudeCodeExtJs() {
    // Все возможные папки расширений: VS Code, VS Code Insiders, Cursor, Windsurf, etc.
    const home = os.homedir();
    const extDirs = [
        path.join(home, '.vscode', 'extensions'),
        path.join(home, '.vscode-insiders', 'extensions'),
        path.join(home, '.cursor', 'extensions'),
        path.join(home, '.windsurf', 'extensions'),
    ];
    // Также читаем переменную окружения если редактор указал свою папку
    if (process.env.VSCODE_EXTENSIONS) extDirs.unshift(process.env.VSCODE_EXTENSIONS);

    // Паттерн: anthropic.claude-code-X.Y.Z-<platform> (любая платформа)
    const EXT_RE = /^anthropic\.claude-code-(\d+)\.(\d+)\.(\d+)/;

    let best = null;
    for (const extDir of extDirs) {
        if (!fs.existsSync(extDir)) continue;
        try {
            for (const d of fs.readdirSync(extDir)) {
                const m = d.match(EXT_RE);
                if (!m) continue;
                const v = [+m[1], +m[2], +m[3]];
                const js = path.join(extDir, d, 'extension.js');
                if (!fs.existsSync(js)) continue;
                if (!best || v[0] > best.v[0] || v[1] > best.v[1] || v[2] > best.v[2]) {
                    best = { js, v };
                }
            }
        } catch (_) {}
    }
    return best ? best.js : null;
}

// ============================================================================
// Usage-патч: перехватывает результат функции ja() в Claude Code
// (той, что fetches /api/oauth/usage) и пишет его в USAGE_CACHE_FILE.
// Это surgical string replacement, а не IIFE-инъекция.
// ============================================================================

// Ищем: внутри ja() после URL-строки /api/oauth/usage есть `return <fn>(<var>.data)`.
// Этот паттерн специфичен — rv4/aE парсеры встречаются только там.
// Группы: 1=funcName (rv4), 2=varName (G)
const USAGE_RETURN_RE = /return\s+(\w+)\s*\(\s*(\w+)\.data\s*\)/;

function buildUsageReplacement(funcName, varName) {
    const cacheFile = jsEscape(USAGE_CACHE_FILE);
    // Оборачиваем оригинальный вызов в IIFE, которое логирует результат.
    // Весь side-effect в try/catch — если что-то не так, не ломаем ja().
    return `return ${USAGE_PATCH_MARKER}(function(_r){try{require("fs").writeFileSync("${cacheFile}",JSON.stringify({data:_r,ts:Date.now()}))}catch(e){}return _r})(${funcName}(${varName}.data))`;
}

// Снимаем предыдущий usage-патч, если есть. Возвращает строку без нашей обёртки.
function stripUsagePatch(content) {
    // Шаблон обёртки: return /*ctxMonUsage*/(function(_r){...})(ORIG)
    // Нужно извлечь ORIG=funcName(varName.data) и восстановить: return funcName(varName.data)
    if (content.indexOf(USAGE_PATCH_MARKER) === -1) return { content, wasPresent: false };
    // [\s\S]*? — non-greedy матч любых символов, включая переносы строк.
    // Тело function(_r){...} содержит вложенные { и }, поэтому нельзя использовать [^}].
    const escapedMarker = USAGE_PATCH_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
        'return\\s+' + escapedMarker + '\\(function\\(_r\\)\\{[\\s\\S]*?\\}\\)\\((\\w+\\(\\w+\\.data\\))\\)'
    );
    const m = content.match(re);
    if (!m) return { content, wasPresent: true, malformed: true };
    const restored = content.replace(m[0], `return ${m[1]}`);
    return { content: restored, wasPresent: true };
}

// Применяет usage-патч к содержимому. Возвращает { content, status }.
function applyUsagePatchToContent(content) {
    // 1. Снимаем предыдущий патч (если есть) — на случай изменения формата
    const stripped = stripUsagePatch(content);
    content = stripped.content;

    // 2. Ищем якорь: строку /api/oauth/usage
    const urlIdx = content.indexOf('/api/oauth/usage');
    if (urlIdx === -1) return { content, status: 'usage-url-not-found' };

    // 3. В окне после URL (2000 символов) ищем паттерн return X(Y.data)
    const window = content.substring(urlIdx, urlIdx + 2000);
    const m = window.match(USAGE_RETURN_RE);
    if (!m) return { content, status: 'usage-return-not-found' };

    const [returnStmt, funcName, varName] = m;
    const replacement = buildUsageReplacement(funcName, varName);

    // 4. Заменяем ровно один раз в окне
    const returnIdxInWindow = window.indexOf(returnStmt);
    const absoluteReturnIdx = urlIdx + returnIdxInWindow;
    const patched = content.substring(0, absoluteReturnIdx) + replacement + content.substring(absoluteReturnIdx + returnStmt.length);

    return { content: patched, status: stripped.wasPresent ? 'usage-reapplied' : 'usage-applied' };
}

function buildSessionTrackingPatch(extCtx, commsVar, vscodeMod) {
    const trackFile = jsEscape(ACTIVE_SESSION_FILE);
    // Неинвазивный подход: только чтение activeSessionId через polling + window focus.
    // Не подменяем property — это может ломать внутреннюю логику Claude Code.
    // Весь код обёрнут в try/catch: если переменные extCtx/commsVar/vscodeMod угаданы
    // неверно в новой версии Claude Code, патч молча откажет вместо того чтобы
    // уронить activate() и сломать всё расширение.
    return (
        PATCH_START +
        '(function(){try{' +
        'var fs=require("fs");' +
        `var trackFile="${trackFile}";` +
        'var lastId=null;' +
        'function writeId(id){' +
        'if(!id||id===lastId)return;' +
        'lastId=id;' +
        'try{fs.writeFileSync(trackFile,JSON.stringify({sessionId:id,ts:Date.now()}));}catch(e){}' +
        '}' +
        'var h=setInterval(function(){' +
        `try{writeId(${commsVar}.activeSessionId);}catch(e){}` +
        '},500);' +
        `var _fw=${vscodeMod}.window.onDidChangeWindowState(function(s){` +
        `if(s.focused){try{writeId(${commsVar}.activeSessionId);}catch(e){}}` +
        '});' +
        `${extCtx}.subscriptions.push(_fw);` +
        `${extCtx}.subscriptions.push({dispose:function(){clearInterval(h);}});` +
        '}catch(e){try{console.error("[ctx-monitor] session-tracking install failed:",e);}catch(_){}}' +
        '})();' +
        PATCH_END
    );
}

function applyPatchIfNeeded() {
    const extJs = findClaudeCodeExtJs();
    if (!extJs || !fs.existsSync(extJs)) return { status: 'no-claude-code' };

    let content = fs.readFileSync(extJs, 'utf8');

    // Убираем старый session-tracking патч если есть — вдруг поменялись имена переменных
    const oldStart = content.indexOf(PATCH_START);
    const oldEnd = content.indexOf(PATCH_END);
    let wasPresent = false;
    if (oldStart !== -1 && oldEnd !== -1) {
        const oldPatch = content.substring(oldStart, oldEnd + PATCH_END.length);
        content = content.substring(0, oldStart) + content.substring(oldEnd + PATCH_END.length);
        wasPresent = true;
        // Если старый патч идентичен новому (по якорю) — ничего не делать
        // (определяем чуть ниже после построения нового патча)
        var savedOldPatch = oldPatch;
    }

    // Пробуем по очереди все anchor-паттерны
    let commsVar, extCtx, vscodeMod, matchedAnchor = null;
    for (const pat of ANCHOR_PATTERNS) {
        const m = content.match(pat);
        if (m) {
            [, commsVar, extCtx, vscodeMod] = m;
            matchedAnchor = pat;
            break;
        }
    }

    // Если ни один якорь не сработал — пробуем семантический fallback
    // (независимый поиск переменных по стабильным API-именам)
    if (!matchedAnchor) {
        const ec = content.match(EXT_CTX_RE);
        const cv = content.match(COMMS_VAR_RE);
        const vm = content.match(VSCODE_MOD_RE);
        if (ec && cv && vm) {
            extCtx = ec[1];
            commsVar = cv[1];
            vscodeMod = vm[1];
        } else {
            return { status: 'anchor-not-found' };
        }
    }

    const newPatch = buildSessionTrackingPatch(extCtx, commsVar, vscodeMod);

    // Если старый патч идентичен новому — ничего не меняем (экономим backup и reload)
    if (wasPresent && savedOldPatch === newPatch) {
        return { status: 'already-applied' };
    }

    // Ищем безопасную точку вставки — только после boundary (; } */ или начало файла).
    // Приоритет: MCP end marker > ближайший ; после anchor > ближайший ; после activeSessionId
    let insertAt = -1;
    const mcpEndIdx = content.indexOf(MCP_PATCH_END);
    if (mcpEndIdx !== -1) {
        insertAt = mcpEndIdx + MCP_PATCH_END.length;
    } else if (matchedAnchor) {
        // Для anchor'а — вставка ПОСЛЕ найденного места, но до ближайшего следующего ;
        // Без этого вставка будет внутри выражения, что ломает JS.
        const m = content.match(matchedAnchor);
        const anchorEnd = m.index + m[0].length;
        const semicolon = content.indexOf(';', anchorEnd);
        if (semicolon === -1 || semicolon - anchorEnd > 2000) {
            return { status: 'no-safe-boundary' };
        }
        insertAt = semicolon + 1;
    } else {
        // Semantic fallback: ближайший ; после commsVar.activeSessionId
        const idx = content.indexOf(`${commsVar}.activeSessionId`);
        if (idx === -1) return { status: 'anchor-not-found' };
        const semicolon = content.indexOf(';', idx);
        if (semicolon === -1) return { status: 'no-safe-boundary' };
        insertAt = semicolon + 1;
    }

    // Проверка: символ(ы) перед insertAt должны быть boundary (конец выражения/блока).
    // Без этого наша вставка попадает внутрь выражения → ломает JS.
    const prev1 = content[insertAt - 1];
    const prev2 = content.substring(insertAt - 2, insertAt);
    const isBoundary = (prev1 === ';' || prev1 === '}' || prev1 === '\n' || prev2 === '*/');
    if (!isBoundary) {
        return { status: 'unsafe-boundary', prev: content.substring(Math.max(0, insertAt - 10), insertAt) };
    }

    let patched = content.substring(0, insertAt) + newPatch + content.substring(insertAt);

    // Применяем usage-патч (surgical replacement внутри ja()).
    // Если не удалось — не критично, session-tracking всё равно работает.
    const usageResult = applyUsagePatchToContent(patched);
    let usageStatus = usageResult.status;
    if (usageResult.status === 'usage-applied' || usageResult.status === 'usage-reapplied') {
        patched = usageResult.content;
    }

    try {
        // Пристиновый бэкап — создаётся ОДИН раз, при самом первом патче.
        // Сохраняет оригинальный extension.js для отката если что-то сломается.
        const pristineBak = extJs + '.pristine-ctxmon';
        if (!fs.existsSync(pristineBak)) {
            // content уже содержит версию файла без нашего session-tracking патча
            // (старый наш патч стрипнут выше, см. блок PATCH_START/PATCH_END).
            // MCP-патч, если есть, остаётся — это нормально.
            fs.writeFileSync(pristineBak, content);
        }
        // Rolling бэкап предыдущего состояния
        fs.copyFileSync(extJs, extJs + '.bak-ctxmon');
        fs.writeFileSync(extJs, patched);
        return { status: wasPresent ? 're-applied' : 'applied', usageStatus, extJs };
    } catch (e) {
        return { status: 'write-failed', error: String(e) };
    }
}

function revertPatch() {
    const extJs = findClaudeCodeExtJs();
    if (!extJs) return { status: 'no-claude-code' };
    const pristineBak = extJs + '.pristine-ctxmon';
    if (!fs.existsSync(pristineBak)) return { status: 'no-backup' };
    try {
        fs.copyFileSync(pristineBak, extJs);
        return { status: 'reverted' };
    } catch (e) {
        return { status: 'revert-failed', error: String(e) };
    }
}

// ============================================================================
// Логика чтения контекстного окна
// ============================================================================

function encodeCwd(cwd) { return cwd.replace(/[^a-zA-Z0-9]/g, '-'); }

// Читает кэш с 5hr/weekly utilization, если он актуален.
// Возвращает {fiveHour: 77, sevenDay: 50} или null.
// Данные считаются устаревшими через 2 минуты (Claude Code сам обновляет чаще).
function readUsageCache() {
    try {
        if (!fs.existsSync(USAGE_CACHE_FILE)) return null;
        const raw = JSON.parse(fs.readFileSync(USAGE_CACHE_FILE, 'utf8'));
        if (!raw?.data || !raw?.ts) return null;
        // Показываем последние известные данные без ограничения по времени
        const result = {};
        if (raw.data.fiveHour?.utilization != null) result.fiveHour = Math.round(raw.data.fiveHour.utilization);
        if (raw.data.sevenDay?.utilization != null) result.sevenDay = Math.round(raw.data.sevenDay.utilization);
        return Object.keys(result).length ? result : null;
    } catch (_) { return null; }
}

function getContextWindow(modelId, totalTokens) {
    if (!modelId) return 200000;
    const m = modelId.toLowerCase();
    if (m.includes('opus')) return 1000000;
    if (totalTokens > 200000) return 1000000;
    return 200000;
}

function getActiveSession() {
    try {
        if (fs.existsSync(ACTIVE_SESSION_FILE)) {
            const tracked = JSON.parse(fs.readFileSync(ACTIVE_SESSION_FILE, 'utf8'));
            if (tracked?.sessionId) {
                for (const file of fs.readdirSync(SESSIONS_DIR)) {
                    if (!file.endsWith('.json')) continue;
                    try {
                        const data = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, file), 'utf8'));
                        if (data.sessionId === tracked.sessionId) return data;
                    } catch (_) {}
                }
            }
        }
    } catch (_) {}

    try {
        let latest = null, latestMtime = 0;
        for (const file of fs.readdirSync(SESSIONS_DIR)) {
            if (!file.endsWith('.json')) continue;
            const filePath = path.join(SESSIONS_DIR, file);
            try {
                const mtime = fs.statSync(filePath).mtimeMs;
                if (mtime <= latestMtime) continue;
                const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                if (data.entrypoint === 'claude-vscode') { latestMtime = mtime; latest = data; }
            } catch (_) {}
        }
        return latest;
    } catch (_) { return null; }
}

// Читает хвост JSONL-файла (последние ~8KB) и ищет последнюю assistant-запись с usage.
// Не читает весь файл — безопасно для файлов 20MB+.
function readUsageFromJsonl(jsonlFile) {
    try {
        const stat = fs.statSync(jsonlFile);
        if (!stat || stat.size === 0) return null;

        const TAIL = 8192;
        const readSize = Math.min(stat.size, TAIL);
        const buf = Buffer.alloc(readSize);
        const fd = fs.openSync(jsonlFile, 'r');
        try {
            fs.readSync(fd, buf, 0, readSize, stat.size - readSize);
        } finally {
            fs.closeSync(fd);
        }

        // Первая строка может быть обрезана — отбрасываем до первого '\n'
        const text = buf.toString('utf8');
        const firstNewline = text.indexOf('\n');
        const lines = (firstNewline === -1 ? text : text.slice(firstNewline + 1))
            .split('\n').reverse();

        for (const line of lines) {
            if (!line.trim()) continue;
            try {
                const entry = JSON.parse(line);
                if (entry.type === 'assistant' && entry.message?.usage) {
                    const u = entry.message.usage;
                    const total = (u.input_tokens || 0)
                        + (u.cache_creation_input_tokens || 0)
                        + (u.cache_read_input_tokens || 0);
                    const ctxWindow = getContextWindow(entry.message?.model, total);
                    const pct = Math.round((total / ctxWindow) * 100);
                    const ctxLabel = ctxWindow >= 1000000 ? (ctxWindow / 1000000) + 'M' : Math.round(ctxWindow / 1000) + 'K';
                    const modelId = entry.message?.model || '';
                    const modelMatch = modelId.match(/claude-(\w+)-/);
                    const modelName = modelMatch ? modelMatch[1].charAt(0).toUpperCase() + modelMatch[1].slice(1) : '';
                    return { pct, ctxLabel, modelName };
                }
            } catch (_) {}
        }
        return null;
    } catch (_) { return null; }
}

function getUsageFromSession(session) {
    if (!session?.sessionId || !session?.cwd) return null;
    const projectDir = path.join(PROJECTS_DIR, encodeCwd(session.cwd));

    const primaryResult = readUsageFromJsonl(path.join(projectDir, session.sessionId + '.jsonl'));
    if (primaryResult) return primaryResult;

    try {
        if (!fs.existsSync(projectDir)) return null;
        let bestResult = null, bestMtime = 0;
        for (const file of fs.readdirSync(projectDir)) {
            if (!file.endsWith('.jsonl') || file === session.sessionId + '.jsonl') continue;
            const filePath = path.join(projectDir, file);
            try {
                const mtime = fs.statSync(filePath).mtimeMs;
                if (mtime <= bestMtime) continue;
                const result = readUsageFromJsonl(filePath);
                if (result) { bestMtime = mtime; bestResult = result; }
            } catch (_) {}
        }
        return bestResult;
    } catch (_) { return null; }
}

// ============================================================================
// Verify-and-retry: защита от race condition с другими патчерами
// (например, MCP Auto-Reconnect Patch тоже пишет в extension.js Claude Code)
// ============================================================================

let verifyScheduled = false;

function scheduleVerify(output) {
    if (verifyScheduled) return;
    verifyScheduled = true;
    setTimeout(() => {
        verifyScheduled = false;
        const extJs = findClaudeCodeExtJs();
        if (!extJs || !fs.existsSync(extJs)) return;
        try {
            const content = fs.readFileSync(extJs, 'utf8');
            if (!content.includes(PATCH_START)) {
                output.appendLine('[ctx-monitor] Verify: patch missing (race with another patcher?) — re-applying');
                const r = applyPatchIfNeeded();
                output.appendLine(`[ctx-monitor] Re-apply status: ${r.status}`);
                if (r.status === 'applied' || r.status === 're-applied') {
                    scheduleVerify(output);
                }
            }
        } catch (e) {
            output.appendLine(`[ctx-monitor] Verify read failed: ${e}`);
        }
    }, 3000);
}

// ============================================================================
// Activate / deactivate
// ============================================================================

async function activate(context) {
    const output = vscode.window.createOutputChannel('Claude Context Monitor');
    context.subscriptions.push(output);

    // 1. Применяем патч (если нужно) в extension.js Claude Code
    const patchResult = applyPatchIfNeeded();
    output.appendLine(`[ctx-monitor] Patch status: ${patchResult.status}`);

    if (patchResult.status === 'applied' || patchResult.status === 're-applied') {
        scheduleVerify(output);
        const action = await vscode.window.showInformationMessage(
            'Claude Context Monitor: session-tracking patch applied to Claude Code. Reload window to activate?',
            'Reload', 'Later'
        );
        if (action === 'Reload') {
            vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
    } else if (patchResult.status === 'already-applied') {
        // Всё равно планируем verify — на случай, если другой патчер затрёт после нас
        scheduleVerify(output);
    } else if (patchResult.status === 'anchor-not-found' || patchResult.status === 'no-safe-boundary' || patchResult.status === 'unsafe-boundary') {
        const action = await vscode.window.showWarningMessage(
            `Claude Context Monitor: could not safely apply patch (${patchResult.status}). Claude Code untouched. Status bar will use fallback (mtime).`,
            'Revert previous patch', 'Open log'
        );
        if (action === 'Revert previous patch') {
            const r = revertPatch();
            vscode.window.showInformationMessage(`Откат: ${r.status}`);
            if (r.status === 'reverted') vscode.commands.executeCommand('workbench.action.reloadWindow');
        } else if (action === 'Open log') {
            output.show();
        }
    }

    // 2. Команды
    context.subscriptions.push(
        vscode.commands.registerCommand('claudeCtxMonitor.openAccountUsage', () => {
            openAccountUsagePanel(context);
        }),
        vscode.commands.registerCommand('claudeCtxMonitor.applyPatch', async () => {
            const r = applyPatchIfNeeded();
            output.appendLine(`[ctx-monitor] Manual apply status: ${r.status}`);
            vscode.window.showInformationMessage(`Claude Context Monitor: ${r.status}`);
            if (r.status === 'applied' || r.status === 're-applied') {
                scheduleVerify(output);
                vscode.commands.executeCommand('workbench.action.reloadWindow');
            }
        }),
        vscode.commands.registerCommand('claudeCtxMonitor.revertPatch', async () => {
            const r = revertPatch();
            output.appendLine(`[ctx-monitor] Revert status: ${r.status}`);
            vscode.window.showInformationMessage(`Claude Context Monitor revert: ${r.status}`);
            if (r.status === 'reverted') {
                vscode.commands.executeCommand('workbench.action.reloadWindow');
            }
        })
    );

    // 3. Status bar items
    const BAR_COLOR_NORMAL = '#666666';
    const BAR_COLOR_WARN   = '#8B4040';

    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1004);
    statusBar.tooltip = 'Claude Code: context window & usage limits. Click to open Account & Usage';
    statusBar.command = 'claudeCtxMonitor.openAccountUsage';
    statusBar.show();
    context.subscriptions.push(statusBar);

    const bar5h = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1003);
    bar5h.tooltip = 'Session (5hr) usage';
    bar5h.command = 'claudeCtxMonitor.openAccountUsage';
    context.subscriptions.push(bar5h);

    const bar7d = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1002);
    bar7d.tooltip = 'Weekly (7d) usage';
    bar7d.command = 'claudeCtxMonitor.openAccountUsage';
    context.subscriptions.push(bar7d);

    function usageBar(pct, width) {
        const n = Math.round((pct / 100) * width);
        return '$(bar-on)'.repeat(n) + '$(bar-off)'.repeat(width - n);
    }

    function barColor(pct) {
        return pct >= 50 ? BAR_COLOR_WARN : BAR_COLOR_NORMAL;
    }

    function timeUntil(isoString) {
        if (!isoString) return null;
        const ms = new Date(isoString) - Date.now();
        if (ms <= 0) return 'now';
        const totalMin = Math.round(ms / 60000);
        if (totalMin < 60) return `${totalMin}m`;
        const hours = Math.floor(totalMin / 60);
        if (hours < 24) return `${hours}h`;
        const days = Math.floor(hours / 24);
        return `${days}d`;
    }

    function update() {
        const session = getActiveSession();
        const result = session ? getUsageFromSession(session) : null;
        const raw = (() => {
            try {
                if (!fs.existsSync(USAGE_CACHE_FILE)) return null;
                const r = JSON.parse(fs.readFileSync(USAGE_CACHE_FILE, 'utf8'));
                return r?.data || null;
            } catch (_) { return null; }
        })();
        const usage = readUsageCache();

        statusBar.text = result
            ? `$(claude-clawd)  ${result.modelName}  ${result.pct}% of ${result.ctxLabel}`
            : '$(claude-clawd)  --';

        if (usage?.fiveHour != null) {
            const pct = usage.fiveHour;
            const resets = timeUntil(raw?.fiveHour?.resetsAt);
            bar5h.text = `5h ${usageBar(pct, 5)} ${pct}%`;
            bar5h.color = barColor(pct);
            bar5h.tooltip = `Session (5hr)  —  ${pct}%${resets ? `  —  Resets in ${resets}` : ''}`;
            bar5h.show();
        } else {
            bar5h.hide();
        }
        if (usage?.sevenDay != null) {
            const pct = usage.sevenDay;
            const resets = timeUntil(raw?.sevenDay?.resetsAt);
            bar7d.text = `7d ${usageBar(pct, 5)} ${pct}%`;
            bar7d.color = barColor(pct);
            bar7d.tooltip = `Weekly (7 day)  —  ${pct}%${resets ? `  —  Resets in ${resets}` : ''}`;
            bar7d.show();
        } else {
            bar7d.hide();
        }
    }

    update();
    const timer = setInterval(update, 3000);
    context.subscriptions.push({ dispose: () => clearInterval(timer) });
}

function deactivate() {}

module.exports = { activate, deactivate };
