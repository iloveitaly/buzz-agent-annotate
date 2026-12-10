// Multi-chord shortcut listener (Ctrl+H -> r / t), matching rex-annotation's ctrl+h>r.
// Buzz's built-in shortcuts API supports single chords only; this handles two-key sequences safely.

export type ChordAction = "latest" | "threads";

export type ChordOptions = Readonly<{
  timeoutMs?: number;
  isSuppressed?: () => boolean;
  onArmChange?: (armed: boolean) => void;
  onTrigger: (action: ChordAction) => void;
}>;

const MODIFIER_ONLY_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

function matchesLetter(event: KeyboardEvent, letter: string): boolean {
  return (
    event.key.toLowerCase() === letter ||
    event.code === `Key${letter.toUpperCase()}`
  );
}

export function createChordController(options: ChordOptions) {
  const timeoutMs = options.timeoutMs ?? 1000;
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const setArmed = (next: boolean) => {
    if (armed === next) return;
    armed = next;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (next) {
      timer = setTimeout(() => setArmed(false), timeoutMs);
    }
    options.onArmChange?.(next);
  };

  const handleKeyDown = (event: KeyboardEvent): boolean => {
    if (options.isSuppressed?.()) {
      if (armed) setArmed(false);
      return false;
    }

    if (armed) {
      if (MODIFIER_ONLY_KEYS.has(event.key)) {
        return false;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setArmed(false);
        return true;
      }
      if (!event.metaKey && !event.altKey) {
        if (matchesLetter(event, "r") && !event.shiftKey) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setArmed(false);
          options.onTrigger("latest");
          return true;
        }
        if (
          (matchesLetter(event, "r") && event.shiftKey) ||
          matchesLetter(event, "t")
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setArmed(false);
          options.onTrigger("threads");
          return true;
        }
      }
      setArmed(false);
      return false;
    }

    // Arm on exact Ctrl+H (no Cmd/Alt/Shift).
    if (
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      matchesLetter(event, "h")
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      setArmed(true);
      return true;
    }

    return false;
  };

  const dispose = () => setArmed(false);

  return {
    handleKeyDown,
    isArmed: () => armed,
    dispose,
  };
}
