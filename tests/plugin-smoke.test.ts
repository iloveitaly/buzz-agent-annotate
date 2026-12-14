import { describe, expect, it, vi } from "vitest";
import type { BuzzContext } from "../src/buzz-types";

describe("built plugin.js contract", () => {
  it("exports inject & apply and registers QuickView, shortcut, composer bridge, and message action", async () => {
    // @ts-expect-error Built artifact checked at runtime.
    const mod = (await import("../plugin.js")) as {
      inject: readonly string[];
      apply: (ctx: BuzzContext) => void;
    };

    expect(mod.inject).toEqual([
      "react",
      "relay",
      "conversation",
      "shortcuts",
      "pages",
    ]);

    const registerTool = vi.fn();
    const registerMessageAction = vi.fn();
    const registerAccessory = vi.fn();
    const registerShortcut = vi.fn();
    const registerQuickView = vi.fn();
    const openQuickView = vi.fn();

    const makeCtx = (summaryAccessories?: true): BuzzContext => ({
      react: {
        createElement: vi.fn(),
        Fragment: Symbol("Fragment"),
        useState: vi.fn(),
        useEffect: vi.fn(),
        useRef: vi.fn(),
        useMemo: vi.fn(),
        useCallback: vi.fn(),
      },
      relay: { snapshot: () => ({ status: "disconnected" }) },
      conversation: {
        ...(summaryAccessories ? { summaryAccessories } : {}),
        registerTool,
        registerMessageAction,
        registerAccessory,
      },
      shortcuts: { register: registerShortcut },
      pages: { registerQuickView, openQuickView },
      effect: vi.fn(),
      reflect: {
        get: vi.fn(() => undefined) as BuzzContext["reflect"]["get"],
      },
    });

    // Older hosts without summaryAccessories skip summary accessory registration.
    mod.apply(makeCtx());
    expect(registerAccessory).not.toHaveBeenCalled();

    // Buzz 1.0.17+ hosts with summaryAccessories register the reply-summary Annotate chip.
    mod.apply(makeCtx(true));
    expect(registerAccessory).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "annotate-thread-summary",
        placement: "summary",
      }),
    );

    expect(registerTool).toHaveBeenCalled();
    expect(registerMessageAction).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "annotate-message-action",
        placement: "toolbar",
        icon: expect.any(Function),
      }),
    );
    expect(registerQuickView).toHaveBeenCalledWith(
      expect.objectContaining({ id: "annotate-message" }),
    );
    expect(registerShortcut).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "annotate-latest",
        allowInEditable: true,
      }),
    );
    expect(registerShortcut).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "annotate-pick-thread",
        allowInEditable: true,
      }),
    );

    // Triggering either shortcut opens the registered QuickView.
    const latestShortcut = registerShortcut.mock.calls[0]?.[0] as { run: () => void };
    latestShortcut.run();
    const pickThreadShortcut = registerShortcut.mock.calls[1]?.[0] as { run: () => void };
    pickThreadShortcut.run();
    expect(openQuickView).toHaveBeenCalledTimes(2);
    expect(openQuickView).toHaveBeenCalledWith("annotate-message");
  });
});
