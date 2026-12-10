const MAX_BARCODE_LENGTH = 64;

/**
 * Barcode scanners send ASCII by default, but manual entry on an Arabic
 * keyboard can produce Arabic-Indic digits. Normalize those to Latin digits and
 * drop whitespace/control characters so the stored value always matches what
 * the scanner will send at checkout.
 */
export function sanitizeBarcode(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (digit) =>
      String(digit.charCodeAt(0) - 0x0660),
    )
    .replace(/[\u06f0-\u06f9]/g, (digit) =>
      String(digit.charCodeAt(0) - 0x06f0),
    )
    .replace(/[\s\u0000-\u001f\u007f]/g, "")
    .slice(0, MAX_BARCODE_LENGTH);
}

/** Digits-only values of at least EAN-8 length are safe to look up directly. */
export function isLikelyBarcode(value: string): boolean {
  const cleaned = sanitizeBarcode(value);
  return cleaned.length >= 8 && /^\d+$/.test(cleaned);
}

export function isValidBarcodeFormat(value: string): boolean {
  const cleaned = sanitizeBarcode(value);
  if (cleaned.length === 0) {
    return true;
  }

  return /^[\x21-\x7e]+$/.test(cleaned);
}

/** Computes the EAN-13 check digit for the first 12 digits. */
export function ean13CheckDigit(first12: string): string {
  if (!/^\d{12}$/.test(first12)) {
    throw new Error("EAN-13 requires exactly 12 digits");
  }

  let sum = 0;
  for (let index = 0; index < first12.length; index += 1) {
    sum += Number(first12[index]) * (index % 2 === 0 ? 1 : 3);
  }

  return String((10 - (sum % 10)) % 10);
}

/**
 * Generates a store-internal EAN-13. The leading "2" avoids colliding with
 * manufacturer barcodes (in-store ranges start with 20-29).
 */
export function generateInternalEan13(
  random: () => number = Math.random,
): string {
  let body = "200";
  while (body.length < 12) {
    body += Math.floor(random() * 10).toString();
  }

  return `${body}${ean13CheckDigit(body)}`;
}
