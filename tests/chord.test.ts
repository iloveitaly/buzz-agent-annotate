import { afterEach, describe, expect, it, vi } from "vitest";
import { createChordController } from "../src/chord";

function makeKeyEvent(
  key: string,
  opts: Partial<{
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }> = {},
) {
  const preventDefault = vi.fn();
  const stopImmediatePropagation = vi.fn();
  const event = {
    key,
    code: opts.code ?? "",
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
    preventDefault,
    stopImmediatePropagation,
  } as unknown as KeyboardEvent;
  return { event, preventDefault, stopImmediatePropagation };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Ctrl+H multi-chord shortcut controller", () => {
  it("triggers latest annotation on Ctrl+H then r", () => {
    const onTrigger = vi.fn();
    const onArmChange = vi.fn();
    const ctrl = createChordController({ onTrigger, onArmChange });

    const first = makeKeyEvent("h", { ctrlKey: true, code: "KeyH" });
    expect(ctrl.handleKeyDown(first.event)).toBe(true);
    expect(first.preventDefault).toHaveBeenCalled();
    expect(ctrl.isArmed()).toBe(true);
    expect(onArmChange).toHaveBeenCalledWith(true);

    const second = makeKeyEvent("r", { code: "KeyR" });
    expect(ctrl.handleKeyDown(second.event)).toBe(true);
    expect(second.preventDefault).toHaveBeenCalled();
    expect(ctrl.isArmed()).toBe(false);
    expect(onTrigger).toHaveBeenCalledWith("latest");
  });

  it("triggers thread picker on Ctrl+H then t (or Shift+R)", () => {
    const onTrigger = vi.fn();
    const ctrl = createChordController({ onTrigger });

    ctrl.handleKeyDown(makeKeyEvent("h", { ctrlKey: true }).event);
    ctrl.handleKeyDown(makeKeyEvent("t").event);
    expect(onTrigger).toHaveBeenLastCalledWith("threads");

    ctrl.handleKeyDown(makeKeyEvent("h", { ctrlKey: true }).event);
    // Modifier-only Shift press keeps chord armed.
    ctrl.handleKeyDown(makeKeyEvent("Shift", { shiftKey: true }).event);
    expect(ctrl.isArmed()).toBe(true);
    ctrl.handleKeyDown(makeKeyEvent("R", { shiftKey: true }).event);
    expect(onTrigger).toHaveBeenLastCalledWith("threads");
  });

  it("expires after timeout and cancels on Escape or suppression", () => {
    vi.useFakeTimers();
    const onTrigger = vi.fn();
    let suppressed = false;
    const ctrl = createChordController({
      timeoutMs: 1000,
      isSuppressed: () => suppressed,
      onTrigger,
    });

    ctrl.handleKeyDown(makeKeyEvent("h", { ctrlKey: true }).event);
    expect(ctrl.isArmed()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(ctrl.isArmed()).toBe(false);

    ctrl.handleKeyDown(makeKeyEvent("h", { ctrlKey: true }).event);
    ctrl.handleKeyDown(makeKeyEvent("Escape").event);
    expect(ctrl.isArmed()).toBe(false);
    expect(onTrigger).not.toHaveBeenCalled();

    suppressed = true;
    expect(ctrl.handleKeyDown(makeKeyEvent("h", { ctrlKey: true }).event)).toBe(false);
  });
});
