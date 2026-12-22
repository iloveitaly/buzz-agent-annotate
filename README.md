# Buzz Agent Annotate (`com.iloveitaly.annotate`)

Keyboard-first line-by-line annotation plugin for [Buzz Desktop](https://github.com/block/buzz-app) (`>= 1.0.14`), inspired by [rex-annotation](https://github.com/iloveitaly/rex-annotation).

Annotate long AI agent replies in **channels, Solo chats, DMs, and threads** (both inline thread sheets and side-pane thread tabs) without manually typing line numbers or sending multiple fragmented replies. Mark lines `Yes` / `No`, attach inline notes and a general comment, and insert or send everything as one consolidated Markdown reply.

## Install in Buzz Desktop

### From GitHub
1. Open **Settings → Plugins → Manage plugins → Add** (Git tab).
2. Enter:
   - **Git or GitHub repository**: `https://github.com/iloveitaly/buzz-agent-annotate.git`
   - **Branch or tag**: `main`
3. Click **Find**, review access (none requested), leave **Enable plugin** checked, and click **Install plugin**.

Or open this deep link directly in Buzz Desktop:

```text
buzz://plugin-install?repository=https%3A%2F%2Fgithub.com%2Filoveitaly%2Fbuzz-agent-annotate.git&ref=main
```

## Open the annotator

- **Annotate selected or latest message**: press **`Ctrl+Shift+R`** on macOS (`Ctrl+Shift+D` on Windows/Linux) inside any channel, Solo chat, DM, or thread. If a message row is keyboard-selected or has highlighted text, the annotator opens directly on that message; otherwise it opens on the latest message.
- **Pick a different thread / conversation**: press **`Ctrl+Shift+T`** on macOS (`Ctrl+Shift+Alt+D` elsewhere) — or press **`t`** anytime inside the annotator to switch threads.
- **Hover toolbar / message menu**: click the pencil **Annotate message** button in any message's hover toolbar (or right-click → **Annotate message**).
- Both shortcuts are registered natively in **Buzz → Settings → Shortcuts** and can be rebound anytime.

## Keybindings

| Mode | Key | Action |
| --- | --- | --- |
| Annotate | `j` / `k` or `↓` / `↑` | Move line cursor |
| Annotate | `]]` / `[[` | Jump to next / previous heading or list item |
| Annotate | `gg` / `G` | Jump to first / last line |
| Annotate | `Ctrl+D` / `Ctrl+U` | Jump 10 lines down / up |
| Annotate | `v` (or `Shift+↑`/`↓`) | Toggle multi-line range selection |
| Annotate | **`Ctrl+Y`** | Toggle **`Yes`** on current line / selection |
| Annotate | **`Ctrl+N`** | Toggle **`No`** on current line / selection |
| Annotate | **`Enter`** | Open inline comment input on current line / selection |
| Annotate | **`c`** | Add or edit a **general comment** appended to line annotations |
| Annotate | `d` / `x` / `Backspace` | Remove annotation on current line |
| Annotate | `n` / `N` (or `Tab` / `Shift+Tab`) | Jump to next / previous annotated line |
| Annotate | `y` | Copy consolidated Markdown to clipboard |
| Annotate | **`t`** | Open **Thread & conversation picker** (`/` filters, `j`/`k` move, `Enter` switches) |
| Annotate | `r` | Open **Reply picker** (`/` filters, `j`/`k` move, `Enter` switches) |
| Annotate | `p` | Preview exact consolidated Markdown |
| Any view | **`m`** | Toggle formatted / raw Markdown view (persisted across sessions) |
| Any view | **`f`** | Toggle fullscreen size (persisted across sessions) |
| Annotate / Preview | **`Shift+Enter`** | **Insert** into the live channel/thread composer draft (without sending) |
| Annotate / Preview | **`⌘Enter`** (`Ctrl+Enter`) | **Send** consolidated reply immediately to the thread/channel |
| Annotate | `Esc` / `q` | Close (confirms before discarding unsaved notes) |
| Inline editor | `Enter` / `Shift+Enter` | Save comment / insert newline (`Ctrl+Y`/`Ctrl+N` for Yes/No, `Esc` cancels) |

## Permissions & privacy

- **Host permissions**: none (`manifest.json` declares no `host` processes, commands, files, network origins, MCP servers, or agent hooks).
- **Services used**: Buzz's built-in `react`, `relay`, `conversation`, `shortcuts`, `pages`, plus optional `conversationFocus` and `host` clipboard fallback.
- **Storage**: annotations stay in memory only until you copy, insert into a composer draft, or send a reply.

## Development

```sh
git clone https://github.com/iloveitaly/buzz-agent-annotate.git
cd buzz-agent-annotate
pnpm install
pnpm check   # typecheck + build plugin.js + run vitest suite
```

To test a local checkout in Buzz Desktop:
1. Open **Settings → Plugins → Manage plugins → Add → Browse** (under *Add from folder*) and choose your clone directory.
2. After edits, run `pnpm check && buzzodz plugin reload com.iloveitaly.annotate`.

## License

[MIT](LICENSE)
