import { useEffect, useRef } from "react";

export type HotkeyBinding = {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  /** Allow the shortcut while an input, textarea or select is focused. */
  allowInInput?: boolean;
  /** Set false to register a binding that should be ignored temporarily. */
  enabled?: boolean;
  preventDefault?: boolean;
  handler: () => void;
};

type HotkeyEventLike = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName;
  return (
    tagName === "INPUT" ||
    tagName === "TEXTAREA" ||
    tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function matchesHotkey(
  event: HotkeyEventLike,
  binding: Pick<HotkeyBinding, "key" | "ctrl" | "alt" | "shift">,
): boolean {
  const wantsCtrl = Boolean(binding.ctrl);
  const hasCtrl = event.ctrlKey || event.metaKey;

  if (wantsCtrl !== hasCtrl) {
    return false;
  }

  if (Boolean(binding.alt) !== event.altKey) {
    return false;
  }

  if (Boolean(binding.shift) !== event.shiftKey) {
    return false;
  }

  return event.key.toLowerCase() === binding.key.toLowerCase();
}

/**
 * Registers POS keyboard shortcuts on the window. Bindings are kept in a ref so
 * handlers always see the latest state without re-registering the listener.
 */
export function useHotkeys(bindings: HotkeyBinding[], enabled = true): void {
  const bindingsRef = useRef(bindings);

  useEffect(() => {
    bindingsRef.current = bindings;
  }, [bindings]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented) {
        return;
      }

      const editable = isEditableTarget(event.target);
      const binding = bindingsRef.current.find((candidate) => {
        if (candidate.enabled === false) {
          return false;
        }

        if (editable && !candidate.allowInInput) {
          return false;
        }

        return matchesHotkey(event, candidate);
      });

      if (!binding) {
        return;
      }

      if (binding.preventDefault !== false) {
        event.preventDefault();
      }

      binding.handler();
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [enabled]);
}
