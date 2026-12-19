// Scoped CSS using Buzz design tokens with clean light/dark fallbacks.

export const ANNOTATE_STYLES = `
.buzz-dialog:has([data-iloveitaly-annotate="root"]) {
  --dialog-top: 3.25rem;
  --dialog-available-height: calc(100dvh - 5rem);
  width: min(76rem, calc(100vw - 3rem));
  max-width: none;
  height: min(56rem, var(--dialog-available-height));
  max-height: var(--dialog-available-height);
}

.buzz-dialog:has([data-iloveitaly-annotate="root"][data-fullscreen="true"]) {
  --dialog-top: 3.25rem;
  --dialog-available-height: calc(100dvh - 4.5rem);
  width: calc(100vw - 2.5rem);
  max-width: none;
  height: var(--dialog-available-height);
  max-height: var(--dialog-available-height);
}

[data-iloveitaly-annotate="root"] {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--text-standard, #1a1a1a);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  outline: none;
}

[data-iloveitaly-annotate="root"] * {
  box-sizing: border-box;
}

.ba-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  flex-shrink: 0;
}

.ba-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.ba-title {
  font-weight: 600;
  font-size: var(--type-size-14, 14px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ba-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.3;
  background: var(--affordance-subtle, rgba(128, 128, 128, 0.14));
  color: var(--text-subtle, #666);
  white-space: nowrap;
}

.ba-pill-accent {
  background: rgba(59, 130, 246, 0.16);
  color: var(--text-standard, inherit);
  font-weight: 500;
}

.ba-pill-visual {
  background: rgba(234, 179, 8, 0.22);
  color: var(--text-standard, inherit);
  font-weight: 600;
}

.ba-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ba-btn {
  appearance: none;
  border: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.25));
  background: var(--affordance-subtle, rgba(128, 128, 128, 0.1));
  color: var(--text-standard, inherit);
  border-radius: 6px;
  padding: 4px 9px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.4;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.ba-btn:hover:not(:disabled) {
  background: var(--affordance-subtle-hover, rgba(128, 128, 128, 0.18));
}

.ba-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.ba-btn-primary {
  background: var(--affordance-accent-prominent, var(--affordance-prominent, #2563eb));
  border-color: transparent;
  color: var(--text-on-accent, var(--text-on-prominent, #fff));
  font-weight: 500;
}

.ba-btn-primary:hover:not(:disabled) {
  background: var(
    --affordance-accent-prominent-hover,
    var(--affordance-prominent-hover, #1d4ed8)
  );
}

.ba-btn-yes {
  background: color-mix(in srgb, #2d8a60 20%, transparent);
  border-color: color-mix(in srgb, #2d8a60 48%, transparent);
  color: var(--text-standard, inherit);
}

.ba-btn-yes:hover:not(:disabled) {
  background: color-mix(in srgb, #2d8a60 30%, transparent);
}

.ba-btn-no {
  background: color-mix(in srgb, #c94558 20%, transparent);
  border-color: color-mix(in srgb, #c94558 48%, transparent);
  color: var(--text-standard, inherit);
}

.ba-btn-no:hover:not(:disabled) {
  background: color-mix(in srgb, #c94558 30%, transparent);
}

.ba-kbd {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.16);
  opacity: 0.85;
}

.ba-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 0;
}

.ba-empty {
  padding: 28px 18px;
  text-align: center;
  color: var(--text-subtle, #666);
}

.ba-line-wrap {
  border-left: 3px solid transparent;
  transition: background 80ms ease;
}

.ba-line-wrap[data-active="true"] {
  background: var(--affordance-selected, rgba(59, 130, 246, 0.12));
  border-left-color: var(--affordance-accent, #3b82f6);
}

.ba-line-wrap[data-selected="true"] {
  background: rgba(234, 179, 8, 0.16);
  border-left-color: rgba(234, 179, 8, 0.85);
}

.ba-line-wrap[data-verdict="yes"] {
  background: color-mix(in srgb, #2d8a60 11%, transparent);
}

.ba-line-wrap[data-verdict="no"] {
  background: color-mix(in srgb, #c94558 11%, transparent);
}

.ba-line-wrap[data-verdict="comment"] {
  background: color-mix(in srgb, #3b82f6 10%, transparent);
}

.ba-line-wrap[data-active="true"][data-verdict="yes"] {
  background: color-mix(in srgb, #2d8a60 20%, transparent);
  border-left-color: #2d8a60;
}

.ba-line-wrap[data-active="true"][data-verdict="no"] {
  background: color-mix(in srgb, #c94558 20%, transparent);
  border-left-color: #c94558;
}

.ba-line-wrap[data-active="true"][data-verdict="comment"] {
  background: color-mix(in srgb, #3b82f6 18%, transparent);
  border-left-color: #3b82f6;
}

.ba-line-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 128px;
  gap: 8px;
  align-items: start;
  padding: 3px 14px 3px 8px;
  cursor: pointer;
}

.ba-row-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  height: 21px;
}

.ba-row-btn {
  height: 21px;
  padding: 0 7px;
  font-size: 11.5px;
  line-height: 1;
}

.ba-line-num {
  text-align: right;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  line-height: 21px;
  color: var(--text-subtle, #888);
  user-select: none;
  opacity: 0.7;
}

.ba-line-text {
  min-width: 0;
  width: 100%;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 21px;
}

[data-raw="true"] .ba-line-text[data-kind="heading"] {
  font-weight: 700;
  font-size: 15px;
  padding-top: 4px;
}

.ba-line-text[data-kind="code"],
[data-raw="true"] .ba-line-text[data-kind="code-fence"] {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  line-height: 21px;
  background: var(--surface-inset, rgba(128, 128, 128, 0.09));
  padding: 0 6px;
  border-radius: 4px;
}

[data-raw="true"] .ba-line-text[data-kind="quote"] {
  color: var(--text-subtle, #666);
  border-left: 2px solid var(--border-prominent, rgba(128, 128, 128, 0.4));
  padding-left: 8px;
}

.ba-line-text[data-kind="blank"] {
  min-height: 14px;
}

.ba-md-code {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.88em;
  background: var(--surface-inset, rgba(128, 128, 128, 0.11));
  border: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.18));
  padding: 0 4px;
  border-radius: 4px;
}

.ba-md-link {
  color: var(--text-link, #2563eb);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.ba-md-link:hover {
  opacity: 0.85;
}

.ba-md-file-ref {
  display: inline-block;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 0.88em;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(59, 130, 246, 0.11);
  border: 1px solid rgba(59, 130, 246, 0.25);
  color: var(--text-standard, inherit);
}

.ba-md-del {
  opacity: 0.7;
  text-decoration: line-through;
}

.ba-md-heading {
  display: block;
  font-weight: 700;
  line-height: 1.35;
  padding-top: 3px;
}

.ba-md-heading[data-level="1"] {
  font-size: 17px;
}

.ba-md-heading[data-level="2"] {
  font-size: 15.5px;
}

.ba-md-heading[data-level="3"] {
  font-size: 14.5px;
}

.ba-md-heading[data-level="4"],
.ba-md-heading[data-level="5"],
.ba-md-heading[data-level="6"] {
  font-size: 14px;
}

.ba-md-list {
  display: flex;
  align-items: baseline;
  gap: 7px;
}

.ba-md-list-marker {
  color: var(--text-subtle, #666);
  font-weight: 600;
  flex-shrink: 0;
  user-select: none;
}

.ba-md-list-body {
  min-width: 0;
  flex: 1 1 auto;
}

.ba-md-check {
  flex-shrink: 0;
  user-select: none;
  font-size: 14px;
  line-height: 1;
  color: var(--text-subtle, #666);
}

.ba-md-check[data-checked="true"] {
  color: #2d8a60;
}

.ba-md-quote {
  display: block;
  color: var(--text-subtle, #666);
  border-left: 2px solid var(--border-prominent, rgba(128, 128, 128, 0.45));
  padding-left: 9px;
}

.ba-md-hr {
  display: block;
  height: 1px;
  margin: 10px 0;
  background: var(--border-prominent, rgba(128, 128, 128, 0.3));
}

.ba-md-fence {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 21px;
}

.ba-md-fence::after {
  content: "";
  flex: 1 1 auto;
  height: 1px;
  background: var(--border-subtle, rgba(128, 128, 128, 0.22));
}

.ba-md-fence-lang {
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  color: var(--text-subtle, #777);
  background: var(--surface-inset, rgba(128, 128, 128, 0.1));
  padding: 0 6px;
  border-radius: 4px;
  text-transform: lowercase;
}

.ba-line-wrap[data-table-role="separator"] .ba-line-row {
  padding-top: 1px;
  padding-bottom: 1px;
}

.ba-md-table-sep {
  display: block;
  height: 2px;
  margin: 2px 0;
  background: var(--border-prominent, rgba(128, 128, 128, 0.38));
  border-radius: 1px;
}

.ba-md-table-row {
  display: grid;
  gap: 12px;
  align-items: start;
  width: 100%;
  padding: 1px 0;
}

.ba-md-table-row[data-role="header"] {
  font-weight: 600;
  font-size: 13px;
  color: var(--text-standard, inherit);
}

.ba-md-table-cell {
  min-width: 0;
  word-break: break-word;
  line-height: 1.45;
}

.ba-line-note {
  margin: 2px 14px 6px 52px;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: var(--type-size-12, 12px);
  line-height: 1.4;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ba-line-note[data-tone="yes"] {
  background: color-mix(in srgb, #2d8a60 18%, transparent);
  border: 1px solid color-mix(in srgb, #2d8a60 45%, transparent);
  color: var(--text-standard, inherit);
}

.ba-line-note[data-tone="no"] {
  background: color-mix(in srgb, #c94558 18%, transparent);
  border: 1px solid color-mix(in srgb, #c94558 45%, transparent);
  color: var(--text-standard, inherit);
}

.ba-line-note[data-tone="comment"] {
  background: color-mix(in srgb, #3b82f6 16%, transparent);
  border: 1px solid color-mix(in srgb, #3b82f6 42%, transparent);
  color: var(--text-standard, inherit);
}

.ba-note-label {
  font-weight: 600;
  margin-right: 6px;
}

.ba-note-remove {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  cursor: pointer;
  padding: 0 3px;
  font-size: 12px;
  line-height: 1;
}

.ba-note-remove:hover {
  opacity: 1;
}

.ba-editor-drawer {
  border-top: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.3));
  background: var(--surface-inset, rgba(128, 128, 128, 0.06));
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.ba-editor-quote {
  margin: 0;
  padding: 6px 10px;
  border-left: 3px solid var(--affordance-accent, #3b82f6);
  background: rgba(128, 128, 128, 0.08);
  border-radius: 0 6px 6px 0;
  font-size: var(--type-size-12, 12px);
  max-height: 76px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.ba-textarea {
  width: 100%;
  resize: vertical;
  min-height: 62px;
  max-height: 160px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.35));
  background: var(--surface-panel, transparent);
  color: var(--text-standard, inherit);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  line-height: 1.45;
  outline: none;
}

.ba-textarea:focus {
  border-color: var(--affordance-accent, #3b82f6);
}

.ba-editor-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ba-editor-hint {
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
}

.ba-general-bar {
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  padding: 7px 14px;
  background: rgba(59, 130, 246, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: var(--type-size-12, 12px);
  cursor: pointer;
  flex-shrink: 0;
}

.ba-general-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.ba-picker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  border-left: 3px solid transparent;
  cursor: pointer;
}

.ba-picker-row[data-active="true"] {
  background: var(--affordance-selected, rgba(59, 130, 246, 0.14));
  border-left-color: var(--affordance-accent, #3b82f6);
}

.ba-picker-main {
  min-width: 0;
  flex: 1 1 auto;
}

.ba-picker-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
  margin-bottom: 2px;
}

.ba-picker-preview {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--type-size-14, 14px);
}

.ba-picker-detail {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--type-size-12, 12px);
  color: var(--text-subtle, #777);
  margin-top: 2px;
}

.ba-filter-bar {
  padding: 8px 14px;
  border-bottom: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  flex-shrink: 0;
}

.ba-filter-input {
  width: 100%;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid var(--border-prominent, rgba(128, 128, 128, 0.35));
  background: var(--surface-panel, transparent);
  color: var(--text-standard, inherit);
  font-family: inherit;
  font-size: var(--type-size-14, 14px);
  outline: none;
}

.ba-filter-input:focus {
  border-color: var(--affordance-accent, #3b82f6);
}

.ba-preview-pre {
  margin: 0;
  padding: 14px 16px;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--font-system-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 13px;
  line-height: 1.55;
}

.ba-status {
  padding: 7px 14px;
  font-size: var(--type-size-12, 12px);
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  background: var(--surface-inset, rgba(128, 128, 128, 0.08));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.ba-status[data-tone="warn"] {
  background: rgba(234, 179, 8, 0.18);
}

.ba-status[data-tone="error"] {
  background: rgba(190, 56, 74, 0.18);
}

.ba-footer {
  border-top: 1px solid var(--border-subtle, rgba(128, 128, 128, 0.2));
  padding: 7px 14px;
  font-size: 11.5px;
  color: var(--text-subtle, #777);
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: center;
  flex-shrink: 0;
}
`;
