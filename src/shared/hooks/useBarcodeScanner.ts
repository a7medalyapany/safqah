import { useEffect, useLayoutEffect, useRef } from "react";

// A HID barcode scanner types like a keyboard but much faster than a human.
// A sequence is a scan when its keystroke gaps are mostly under this
// threshold. We tolerate a few slow gaps because the UI can stall for a frame
// while a scan is being typed (for example right after a previous scan adds a
// cart row); treating one stall as "human typing" used to truncate barcodes.
export const MIN_BARCODE_LENGTH = 4;
export const MAX_KEY_GAP_MS = 60;
// Share of keystrokes that must arrive at scanner speed for a long sequence
// with an isolated UI stall to still count as a scan. Human typing is almost
// entirely slower than MAX_KEY_GAP_MS, so it stays far below this ratio.
export const MIN_FAST_GAP_RATIO = 0.7;
// A single gap longer than this starts a fresh sequence outright.
const SEQUENCE_RESET_MS = 700;
// How long to wait for more keystrokes before committing a scanner that does
// not send Enter. Long enough to survive a busy render, short enough for the
// cashier to see the item appear promptly.
const IDLE_COMMIT_MS = 250;
// After a commit, a scanner's trailing Enter can arrive a few milliseconds
// later (the idle timer may have fired just before it). Swallow that Enter so
// the focused input does not also submit the same barcode.
const COMMIT_COOLDOWN_MS = 120;

type ScanSnapshot = {
  buffer: string;
  gaps: number[];
};

export function isPrintableKey(key: string) {
  return key.length === 1;
}

export function fastGapRatio(gaps: number[]) {
  if (gaps.length === 0) {
    return 1;
  }

  const fast = gaps.filter(
    (gap) => gap >= 0 && gap <= MAX_KEY_GAP_MS,
  ).length;

  return fast / gaps.length;
}

export function shouldAcceptBarcodeScan({
  buffer,
  gaps,
  minLength = MIN_BARCODE_LENGTH,
}: ScanSnapshot & { minLength?: number }) {
  if (buffer.length < minLength) {
    return false;
  }

  if (gaps.length < buffer.length - 1) {
    return false;
  }

  if (gaps.every((gap) => gap >= 0 && gap <= MAX_KEY_GAP_MS)) {
    return true;
  }

  // A scanner interrupted by a busy UI keeps the mostly-fast rhythm. A human
  // typist does not, and short mixed bursts stay rejected by the length gate.
  return buffer.length >= 6 && fastGapRatio(gaps) >= MIN_FAST_GAP_RATIO;
}

export type BarcodeScannerOptions = {
  minLength?: number;
};

export function useBarcodeScanner(
  onScan: (barcode: string) => void,
  enabled: boolean = true,
  options: BarcodeScannerOptions = {},
): void {
  const bufferRef = useRef("");
  const gapsRef = useRef<number[]>([]);
  const lastKeyAtRef = useRef<number | null>(null);
  const lastCommitAtRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const onScanRef = useRef(onScan);
  const optionsRef = useRef(options);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  // Attach synchronously with the commit: a scanner can send its first keydown
  // as soon as the screen paints, before passive effects run. A passive effect
  // here occasionally dropped the first character of the first scan.
  useLayoutEffect(() => {
    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const resetBuffer = () => {
      bufferRef.current = "";
      gapsRef.current = [];
      lastKeyAtRef.current = null;
      clearIdleTimer();
    };

    const commitIfScan = (options?: { keepOnReject?: boolean }) => {
      const { minLength } = optionsRef.current;
      const barcode = bufferRef.current;
      const accepted = shouldAcceptBarcodeScan({
        buffer: barcode,
        gaps: gapsRef.current,
        minLength,
      });

      // The idle timer may fire in the middle of a scan while the UI stalls.
      // Keep the buffer in that case so the remaining characters can complete
      // the same barcode instead of starting a truncated one.
      if (accepted || !options?.keepOnReject) {
        resetBuffer();
      }

      if (accepted) {
        lastCommitAtRef.current = Date.now();
        onScanRef.current(barcode);
      }

      return accepted;
    };

    if (!enabled) {
      resetBuffer();
      return;
    }

    const scheduleIdleCommit = () => {
      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        commitIfScan({ keepOnReject: true });
      }, IDLE_COMMIT_MS);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing) {
        return;
      }

      if (event.key === "Enter" || event.key === "Tab") {
        // Commit on Enter/Tab so scanners that append a suffix work. If this
        // is not a scan (short or slow input), let the event behave normally.
        // The listener runs in the capture phase, so stopping propagation
        // keeps the focused input from also acting on the same Enter.
        const echoedCommit =
          bufferRef.current === "" &&
          Date.now() - lastCommitAtRef.current < COMMIT_COOLDOWN_MS;

        if (commitIfScan() || echoedCommit) {
          lastCommitAtRef.current = Date.now();
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }

      if (
        !isPrintableKey(event.key) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }

      const lastKeyAt = lastKeyAtRef.current;
      const gap = lastKeyAt === null ? null : event.timeStamp - lastKeyAt;
      // Only an established human-speed prefix may be discarded. A short
      // prefix can simply be the beginning of a scan that hit a stalled frame,
      // so it must be kept to avoid truncating the barcode.
      const looksHuman =
        gapsRef.current.length >= 3 && fastGapRatio(gapsRef.current) < 0.5;

      const startNewSequence =
        gap === null ||
        gap > SEQUENCE_RESET_MS ||
        (gap > MAX_KEY_GAP_MS && looksHuman);

      if (startNewSequence) {
        bufferRef.current = event.key;
        gapsRef.current = [];
      } else {
        bufferRef.current += event.key;
        gapsRef.current.push(gap);
      }

      lastKeyAtRef.current = event.timeStamp;
      scheduleIdleCommit();
    };

    window.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      resetBuffer();
    };
  }, [enabled]);
}
