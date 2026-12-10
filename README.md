# Buzz Annotate (`com.iloveitaly.annotate`)

Keyboard-first line-by-line annotation plugin for Buzz Desktop (`>= 1.0.14`), inspired by [rex-annotation](https://github.com/iloveitaly/rex-annotation). Works in **channels, Solo chats, DMs, and threads** (both inline thread sheets and side-pane thread tabs).

## Open the annotator

- **Annotate latest message**: press **`Ctrl+H` then `r`** (`ctrl+h>r`, matching Rex Annotation) — or **`Ctrl+R`** on macOS (`Ctrl+Shift+D` on Windows/Linux) inside any channel, Solo chat, DM, or thread.
- **Pick a different thread / conversation**: press **`Ctrl+H` then `t`** (or `Ctrl+H` then `Shift+R`), or **`Ctrl+Shift+R`** on macOS (`Ctrl+Shift+Alt+D` elsewhere) — or press **`t`** anytime inside the annotator to switch threads.
- **Message menu**: open **`⋯` → Annotate message** on any specific message.
- Single-chord shortcuts are rebindable in **Buzz → Settings → Shortcuts**.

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
| Annotate | `r` | Open **Reply picker** to switch to or annotate earlier messages in this thread |
| Annotate | `p` | Preview exact consolidated Markdown |
| Annotate / Preview | **`Shift+Enter`** | **Insert** into the live channel/thread composer draft (without sending) |
| Annotate / Preview | **`⌘Enter`** (`Ctrl+Enter`) | **Send** consolidated reply immediately to the thread/channel |
| Annotate | `Esc` / `q` | Close (confirms before discarding unsaved notes) |
| Inline editor | `Enter` / `Shift+Enter` | Save comment / insert newline (`Ctrl+Y`/`Ctrl+N` for Yes/No, `Esc` cancels) |

## Install in Buzz Desktop (from this folder)

1. Open **Settings → Plugins → Manage plugins → Add → Browse** (under *Add from folder*).
2. Pick `/Users/mike/Projects/agents/buzz-iloveitaly-annotate`.
3. Enable **Annotate** and click **Install plugin**.

## Development

```sh
pnpm check   # typecheck + build plugin.js + run vitest suite
pnpm build   # rebuild single-file plugin.js
pnpm test    # run unit & built-plugin smoke tests
```
