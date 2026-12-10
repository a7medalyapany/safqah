import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type HTMLAttributes,
  type Ref,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BarcodeField } from "@/shared/components/BarcodeField";
import { getItemByBarcode } from "@/modules/items/api";
import {
  generateInternalEan13,
  isValidBarcodeFormat,
  sanitizeBarcode,
} from "@/modules/items/barcode";
import type { Category, Item, ItemFormValues } from "@/modules/items/types";
import {
  parseAppError,
  toItemFormValues,
  toItemPayload,
} from "@/modules/items/utils";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { invoke } from "@/shared/utils/invoke";

type ItemFormDialogProps = {
  item?: Item | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fills the barcode field when opened from a POS unknown-barcode scan. */
  initialBarcode?: string;
  onCreated?: (item: Item) => void;
  onPrintBarcode?: (item: Item) => void;
};

export function ItemFormDialog({
  item,
  open,
  onOpenChange,
  initialBarcode = "",
  onCreated,
  onPrintBarcode,
}: ItemFormDialogProps) {
  const queryClient = useQueryClient();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [values, setValues] = useState<ItemFormValues>(toItemFormValues(item));
  const [barcodeError, setBarcodeError] = useState("");
  const [barcodeOwner, setBarcodeOwner] = useState<Item | null>(null);
  const [isGeneratingBarcode, setIsGeneratingBarcode] = useState(false);

  const isEdit = Boolean(item);
  const initialBarcodeValue = sanitizeBarcode(initialBarcode);
  const debouncedBarcode = useDebouncedValue(
    sanitizeBarcode(values.barcode),
    300,
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    setValues({
      ...toItemFormValues(item),
      barcode: sanitizeBarcode(item?.barcode ?? initialBarcode),
    });
    setBarcodeError("");
    setBarcodeOwner(null);
  }, [initialBarcode, item, open]);

  useEffect(() => {
    if (!open || isEdit || !initialBarcodeValue) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [initialBarcodeValue, isEdit, open]);

  // Warn before saving when the scanned barcode already belongs to an item.
  // The backend still enforces uniqueness; this is just faster feedback.
  useEffect(() => {
    if (!open) {
      return;
    }

    const barcode = debouncedBarcode;
    if (!barcode) {
      setBarcodeOwner(null);
      return;
    }

    let cancelled = false;

    getItemByBarcode(barcode)
      .then((found) => {
        if (cancelled) {
          return;
        }

        setBarcodeOwner(found.id === item?.id ? null : found);
      })
      .catch(() => {
        if (!cancelled) {
          setBarcodeOwner(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedBarcode, item?.id, open]);

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: () =>
      invoke<Category[]>("list_categories", undefined, { toast: false }),
    staleTime: 30 * 1000,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = toItemPayload(values);

      if (isEdit && item) {
        return invoke<Item>(
          "update_item",
          {
            id: item.id,
            payload,
          },
          { toast: false },
        );
      }

      return invoke<Item>("create_item", { payload }, { toast: false });
    },
    onSuccess: async (savedItem) => {
      await queryClient.invalidateQueries({ queryKey: ["items"] });
      await queryClient.invalidateQueries({ queryKey: ["items-stats"] });
      await queryClient.invalidateQueries({ queryKey: ["pos-items"] });

      if (!isEdit) {
        onCreated?.(savedItem);
      }

      const canPrint = Boolean(savedItem.barcode) && Boolean(onPrintBarcode);

      toast.success(
        isEdit ? "تم تحديث الصنف بنجاح" : "تم إضافة الصنف بنجاح",
        canPrint && onPrintBarcode
          ? {
              action: {
                label: "طباعة الباركود",
                onClick: () => onPrintBarcode(savedItem),
              },
            }
          : undefined,
      );
      onOpenChange(false);
    },
    onError: (error) => {
      const appError = parseAppError(error);

      if (appError.code === "DUPLICATE_BARCODE") {
        setBarcodeError(appError.message_ar);
        return;
      }

      toast.error(appError.message_ar);
    },
  });

  const handleChange = (field: keyof ItemFormValues, value: string) => {
    setValues((current) => ({
      ...current,
      [field]: field === "barcode" ? sanitizeBarcode(value) : value,
    }));

    if (field === "barcode") {
      setBarcodeError("");
      setBarcodeOwner(null);
    }
  };

  const handleGenerateBarcode = async () => {
    setIsGeneratingBarcode(true);

    try {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = generateInternalEan13();

        try {
          const existing = await getItemByBarcode(candidate);

          if (existing.id === item?.id) {
            setValues((current) => ({ ...current, barcode: candidate }));
            setBarcodeOwner(null);
            setBarcodeError("");
            toast.success("تم توليد باركود داخلي");
            return;
          }
        } catch (error) {
          if (parseAppError(error).code === "NOT_FOUND") {
            setValues((current) => ({ ...current, barcode: candidate }));
            setBarcodeOwner(null);
            setBarcodeError("");
            toast.success("تم توليد باركود داخلي");
            return;
          }

          throw error;
        }
      }

      toast.error("تعذر توليد باركود فريد، حاول مرة أخرى");
    } catch (error) {
      toast.error(parseAppError(error).message_ar);
    } finally {
      setIsGeneratingBarcode(false);
    }
  };

  const formatError =
    values.barcode && !isValidBarcodeFormat(values.barcode)
      ? "الباركود يحتوي على رموز غير صالحة"
      : "";
  const ownerError = barcodeOwner
    ? `الباركود مسجل للصنف: ${barcodeOwner.name_ar}`
    : "";
  const displayedBarcodeError = barcodeError || formatError || ownerError;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBarcodeError("");

    if (!values.name_ar.trim()) {
      toast.error("اسم الصنف مطلوب");
      return;
    }

    if (!values.buy_price.trim() || !values.sell_price.trim()) {
      toast.error("يجب إدخال سعر الشراء وسعر البيع");
      return;
    }

    if (formatError) {
      setBarcodeError(formatError);
      return;
    }

    if (barcodeOwner) {
      setBarcodeError(ownerError);
      return;
    }

    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" showCloseButton={false}>
        <DialogHeader className="text-right">
          <DialogTitle>
            {isEdit ? "تعديل بيانات الصنف" : "إضافة صنف جديد"}
          </DialogTitle>
          <DialogDescription>
            امسح باركود العبوة أو أدخله يدويًا، ثم أكمل بيانات الصنف واحفظ.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field
              label="اسم الصنف *"
              value={values.name_ar}
              onChange={(value) => handleChange("name_ar", value)}
              inputRef={nameInputRef}
              required
            />
            <div className="md:col-span-2">
              <BarcodeField
                value={values.barcode}
                onChange={(value) => handleChange("barcode", value)}
                error={displayedBarcodeError}
                autoFocus={open && !isEdit && !initialBarcodeValue}
                onEnter={() => nameInputRef.current?.focus()}
                onGenerate={() => void handleGenerateBarcode()}
                isGenerating={isGeneratingBarcode}
              />
            </div>
            <SelectField
              label="التصنيف"
              value={values.category_id}
              onChange={(value) => handleChange("category_id", value)}
              options={categoriesQuery.data ?? []}
              loading={categoriesQuery.isLoading}
            />
            <Field
              label="الوحدة"
              value={values.unit}
              onChange={(value) => handleChange("unit", value)}
            />
            <Field
              label="سعر الشراء *"
              type="number"
              step="0.001"
              min="0"
              inputMode="decimal"
              value={values.buy_price}
              onChange={(value) => handleChange("buy_price", value)}
              required
            />
            <Field
              label="سعر البيع *"
              type="number"
              step="0.001"
              min="0"
              inputMode="decimal"
              value={values.sell_price}
              onChange={(value) => handleChange("sell_price", value)}
              required
            />
            <Field
              label="الكمية الحالية"
              type="number"
              step="1"
              inputMode="numeric"
              value={values.current_stock}
              onChange={(value) => handleChange("current_stock", value)}
            />
            <Field
              label="الحد الأدنى للمخزون"
              type="number"
              step="1"
              inputMode="numeric"
              value={values.min_stock}
              onChange={(value) => handleChange("min_stock", value)}
            />
            <div hidden>
              <Field
                label="اللون"
                value={values.color}
                onChange={(value) => handleChange("color", value)}
              />
              <Field
                label="المقاس"
                value={values.size}
                onChange={(value) => handleChange("size", value)}
              />
            </div>
          </div>

          <DialogFooter className="flex-row-reverse justify-start gap-2 bg-transparent p-0 pt-2">
            <Button
              type="submit"
              className="min-w-28"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Save />
              )}
              {isEdit ? "حفظ التعديلات" : "إضافة الصنف"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  type?: React.HTMLInputTypeAttribute;
  min?: string;
  step?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  inputRef?: Ref<HTMLInputElement>;
};

function Field({
  label,
  value,
  onChange,
  error,
  required,
  type = "text",
  min,
  step,
  inputMode,
  inputRef,
}: FieldProps) {
  return (
    <label className="space-y-2 text-right">
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <Input
        ref={inputRef}
        dir="rtl"
        type={type}
        min={min}
        step={step}
        inputMode={inputMode}
        value={value}
        required={required}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </label>
  );
}

type SelectFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Category[];
  loading: boolean;
};

function SelectField({
  label,
  value,
  onChange,
  options,
  loading,
}: SelectFieldProps) {
  return (
    <label className="space-y-2 text-right">
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <Select
        value={value || "none"}
        onValueChange={(next) => onChange(next === "none" ? "" : next)}
        disabled={loading}
      >
        <SelectTrigger dir="rtl" className="w-full">
          <SelectValue placeholder={loading ? "جارٍ تحميل التصنيفات..." : undefined} />
        </SelectTrigger>
        <SelectContent dir="rtl">
          <SelectItem value="none">بدون تصنيف</SelectItem>
          {options.map((category) => (
            <SelectItem key={category.id} value={String(category.id)}>
              {category.name_ar}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
