import { describe, expect, it } from "vitest";

import {
  ean13CheckDigit,
  generateInternalEan13,
  isLikelyBarcode,
  isValidBarcodeFormat,
  sanitizeBarcode,
} from "@/modules/items/barcode";

describe("barcode utils", () => {
  it("computes a valid EAN-13 check digit", () => {
    expect(ean13CheckDigit("400638133393")).toBe("1");
    expect(ean13CheckDigit("200000000000")).toBe("8");
  });

  it("rejects an invalid EAN-13 body", () => {
    expect(() => ean13CheckDigit("123")).toThrow();
    expect(() => ean13CheckDigit("abcdefghijkl")).toThrow();
  });

  it("generates a 13-digit internal barcode with a valid check digit", () => {
    const barcode = generateInternalEan13(() => 0.5);

    expect(barcode).toBe("2005555555553");
    expect(barcode).toHaveLength(13);
    expect(barcode.startsWith("2")).toBe(true);
    expect(ean13CheckDigit(barcode.slice(0, 12))).toBe(barcode[12]);
  });

  it("normalizes Arabic-Indic digits and strips whitespace", () => {
    expect(sanitizeBarcode(" ١٢٣٤ ٥٦٧٨ ")).toBe("12345678");
    expect(sanitizeBarcode("۶۲۲۱۰۳")).toBe("622103");
    expect(sanitizeBarcode("62-2103/4")).toBe("62-2103/4");
  });

  it("detects likely barcode values", () => {
    expect(isLikelyBarcode("6221031234567")).toBe(true);
    expect(isLikelyBarcode("biscuit")).toBe(false);
    expect(isLikelyBarcode("1234")).toBe(false);
  });

  it("validates the printable barcode format", () => {
    expect(isValidBarcodeFormat("")).toBe(true);
    expect(isValidBarcodeFormat("6221031234567")).toBe(true);
    expect(isValidBarcodeFormat("ABC-123_4")).toBe(true);
    expect(isValidBarcodeFormat("باركود")).toBe(false);
    expect(isValidBarcodeFormat("123 456")).toBe(true);
  });
});
