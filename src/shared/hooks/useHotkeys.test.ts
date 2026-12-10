import { describe, expect, it } from "vitest";

import { matchesHotkey } from "@/shared/hooks/useHotkeys";

const baseEvent = {
  key: "F2",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

describe("matchesHotkey", () => {
  it("matches function keys regardless of case", () => {
    expect(matchesHotkey(baseEvent, { key: "f2" })).toBe(true);
    expect(matchesHotkey({ ...baseEvent, key: "f2" }, { key: "F2" })).toBe(
      true,
    );
  });

  it("requires modifiers to match exactly", () => {
    expect(matchesHotkey(baseEvent, { key: "F2", ctrl: true })).toBe(false);
    expect(
      matchesHotkey({ ...baseEvent, ctrlKey: true }, { key: "F2", ctrl: true }),
    ).toBe(true);
    expect(
      matchesHotkey({ ...baseEvent, metaKey: true }, { key: "F2", ctrl: true }),
    ).toBe(true);
  });

  it("does not match Ctrl+Enter as plain Enter", () => {
    expect(
      matchesHotkey(
        { ...baseEvent, key: "Enter", ctrlKey: true },
        { key: "Enter" },
      ),
    ).toBe(false);
  });

  it("matches Ctrl+Enter", () => {
    expect(
      matchesHotkey(
        { ...baseEvent, key: "Enter", ctrlKey: true },
        { key: "Enter", ctrl: true },
      ),
    ).toBe(true);
  });

  it("requires alt and shift exactly", () => {
    expect(
      matchesHotkey(
        { ...baseEvent, key: "1", ctrlKey: true, altKey: true },
        { key: "1", ctrl: true },
      ),
    ).toBe(false);
    expect(
      matchesHotkey(
        { ...baseEvent, key: "Enter", ctrlKey: true, shiftKey: true },
        { key: "Enter", ctrl: true },
      ),
    ).toBe(false);
  });
});
