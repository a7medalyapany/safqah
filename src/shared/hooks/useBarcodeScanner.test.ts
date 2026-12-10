import { describe, expect, it } from "vitest";

import {
  fastGapRatio,
  isPrintableKey,
  shouldAcceptBarcodeScan,
} from "@/shared/hooks/useBarcodeScanner";

describe("useBarcodeScanner helpers", () => {
  it("accepts rapid scanner-like input", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "1234567890",
        gaps: [8, 8, 8, 8, 8, 8, 8, 8, 8],
      }),
    ).toBe(true);
  });

  it("accepts a slower scanner whose total time exceeds the old 100ms budget", () => {
    // 13 characters with 45ms gaps = 540ms total, still scanner speed.
    expect(
      shouldAcceptBarcodeScan({
        buffer: "6221031234567",
        gaps: Array.from({ length: 12 }, () => 45),
      }),
    ).toBe(true);
  });

  it("rejects short input", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "123",
        gaps: [5, 5],
      }),
    ).toBe(false);
  });

  it("rejects slow human typing", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "abcdef",
        gaps: [120, 140, 95, 110, 130],
      }),
    ).toBe(false);
  });

  it("accepts the same barcode after a UI stall inside the sequence", () => {
    // A busy render can delay one keydown by tens of milliseconds. The rest of
    // the scan still arrives at scanner speed, so it must not be truncated.
    expect(
      shouldAcceptBarcodeScan({
        buffer: "6221000000011",
        gaps: [8, 8, 8, 8, 120, 8, 8, 8, 8, 8, 8, 8],
      }),
    ).toBe(true);
  });

  it("rejects mixed input that is mostly human speed", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "6221000000011",
        gaps: [8, 8, 120, 140, 95, 110, 130, 160, 120, 90, 150, 140],
      }),
    ).toBe(false);
  });

  it("rejects short mixed bursts even with fast gaps", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "12345",
        gaps: [8, 8, 120, 8],
      }),
    ).toBe(false);
  });

  it("reports the share of scanner-speed gaps", () => {
    const gaps = [8, 8, 8, 120, 8];
    expect(fastGapRatio(gaps)).toBeCloseTo(4 / 5);
    expect(fastGapRatio([])).toBe(1);
  });

  it("rejects a full buffer without enough recorded gaps", () => {
    expect(
      shouldAcceptBarcodeScan({
        buffer: "1234567890",
        gaps: [8, 8],
      }),
    ).toBe(false);
  });

  it("treats single characters as printable keys", () => {
    expect(isPrintableKey("a")).toBe(true);
    expect(isPrintableKey("1")).toBe(true);
  });

  it("skips non-printable keys", () => {
    expect(isPrintableKey("Shift")).toBe(false);
    expect(isPrintableKey("Control")).toBe(false);
    expect(isPrintableKey("Enter")).toBe(false);
  });
});
