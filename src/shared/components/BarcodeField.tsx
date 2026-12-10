import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Loader2, ScanLine, Wand2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { sanitizeBarcode } from "@/modules/items/barcode";

type BarcodeFieldProps = {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  error?: string;
  hint?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onEnter?: () => void;
  onGenerate?: () => void;
  isGenerating?: boolean;
};

/**
 * Barcode input tuned for HID scanners: the "scan" button focuses and selects
 * the field so the next scan replaces the value, Enter never submits the
 * surrounding form, and Arabic-Indic digits are normalized on entry.
 */
export function BarcodeField({
  value,
  onChange,
  label = "الباركود",
  error,
  hint,
  autoFocus = false,
  disabled = false,
  inputRef,
  onEnter,
  onGenerate,
  isGenerating = false,
}: BarcodeFieldProps) {
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const inputId = useId();
  const [isFocused, setIsFocused] = useState(false);

  const setInputRef = (node: HTMLInputElement | null) => {
    localInputRef.current = node;

    if (typeof inputRef === "function") {
      inputRef(node);
    } else if (inputRef) {
      inputRef.current = node;
    }
  };

  useEffect(() => {
    if (!autoFocus) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      localInputRef.current?.focus();
      localInputRef.current?.select();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus]);

  const armScanner = () => {
    localInputRef.current?.focus();
    localInputRef.current?.select();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onChange(sanitizeBarcode(event.currentTarget.value));
      onEnter?.();
      return;
    }

    if (event.key === "Escape") {
      event.currentTarget.blur();
    }
  };

  return (
    <div className="space-y-2 text-right">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-foreground"
      >
        {label}
      </label>

      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            ref={setInputRef}
            id={inputId}
            dir="ltr"
            type="text"
            autoComplete="off"
            spellCheck={false}
            className={cn(
              "h-9 pe-9 text-left font-mono tracking-wider",
              error && "border-destructive",
            )}
            placeholder="امسح الباركود أو اكتبه"
            value={value}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onChange={(event) => onChange(sanitizeBarcode(event.target.value))}
            onKeyDown={handleKeyDown}
          />
          {value ? (
            <button
              type="button"
              className="absolute inset-y-0 end-2 my-auto flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => {
                onChange("");
                armScanner();
              }}
              aria-label="مسح الباركود"
              tabIndex={-1}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <Button
          type="button"
          variant={isFocused ? "default" : "outline"}
          className="h-9 shrink-0"
          disabled={disabled}
          onClick={armScanner}
          title="توجيه الماسح إلى حقل الباركود"
        >
          <ScanLine />
          مسح
        </Button>

        {onGenerate ? (
          <Button
            type="button"
            variant="outline"
            className="h-9 shrink-0"
            disabled={disabled || isGenerating}
            onClick={onGenerate}
            title="توليد باركود داخلي للصنف"
          >
            {isGenerating ? <Loader2 className="animate-spin" /> : <Wand2 />}
            توليد
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <p
          className={cn(
            "text-xs",
            isFocused ? "font-medium text-emerald-700" : "text-muted-foreground",
          )}
        >
          {isFocused
            ? "جاهز للمسح — وجّه الماسح الآن"
            : (hint ?? "امسح الباركود أو اكتبه ثم اضغط Enter")}
        </p>
      )}
    </div>
  );
}
