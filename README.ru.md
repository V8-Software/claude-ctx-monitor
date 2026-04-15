# Claude Context Monitor

> [English version](README.md)

Расширение VS Code, которое показывает состояние сессии Claude Code прямо в строке состояния: активная модель, процент заполнения контекстного окна и бары rate limit на 5 часов и 7 дней.

## Что показывает

- **Модель и контекст** — `$(claude-clawd)  Sonnet  38% of 200K` с иконкой-маскотом в оранжевом цвете
- **Бары rate limit** — `5h ████░ 35%` и `7d ██░░░ 12%` с переходом в тёмно-красный при ≥ 50%
- **Клик открывает Account & Usage** — встроенная панель с прогресс-барами, планом, email и временем сброса
- **Всплывающие подсказки** — `Session (5hr)  —  35%  —  Resets in 2h`

## Как это работает

Расширение читает два файла, которые пишет Claude Code:

| Файл | Содержимое |
|---|---|
| `~/.claude/active-vscode-session.json` | Активная сессия: модель, использованные/доступные токены |
| `~/.claude/usage-cache.json` | Утилизация rate limit: 5 часов, 7 дней, 7 дней Sonnet |
| `~/.claude/.credentials.json` | Информация об аккаунте: email (из JWT), план, тип подписки |

Чтобы заполнить `active-vscode-session.json`, расширение может запатчить `extension.js` установленного расширения Claude Code (команда: **Claude Context Monitor: Apply Session-Tracking Patch**). Патч перехватывает данные активной сессии, которые Claude Code уже вычисляет внутри.

## Установка

1. Скачать `.vsix` из раздела [Releases](../../releases)
2. В VS Code: `Extensions → ⋯ → Установить из VSIX…`
3. Перезагрузить VS Code

## Патч для отслеживания сессии

Процент заполнения контекстного окна требует однократного патча:

1. Открыть Command Palette (`Ctrl+Shift+P`)
2. Выполнить **Claude Context Monitor: Apply Session-Tracking Patch**
3. Перезагрузить VS Code

Патч добавляет небольшую запись JSON в путь обновления сессии Claude Code. Поведение Claude Code при этом не меняется никаким другим образом. При обновлении Claude Code патч накатывается повторно.

> **Примечание:** Патч изменяет `extension.js` внутри установленного расширения Claude Code. Для баров rate limit патч не нужен — они работают из `usage-cache.json` без патча.

## Статус

Ранняя разработка. Протестировано на:
- Windows 10/11
- VS Code 1.93+, Cursor, VS Code Insiders
- Claude Code 2.1.x

Данные rate limit доступны только при активной подписке Claude (Max / Pro / Team / Enterprise).

## Ограничения

- Данные контекста сессии требуют патча (см. выше)
- Данные rate limit берутся из локального кеш-файла, написанного Claude Code; возможна задержка в несколько секунд
- Отображение email требует действующего OAuth-токена в `~/.claude/.credentials.json`
