import { Keyboard } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Shortcut = {
  keys: string[];
  description: string;
};

const POS_SHORTCUTS: Array<{ title: string; items: Shortcut[] }> = [
  {
    title: "التنقل والبحث",
    items: [
      { keys: ["F2"], description: "الانتقال إلى حقل البحث / الباركود" },
      { keys: ["F3"], description: "الانتقال إلى بحث العميل" },
      { keys: ["Esc"], description: "مسح البحث الحالي" },
      { keys: ["Enter"], description: "إضافة الباركود أو نتيجة البحث الوحيدة" },
    ],
  },
  {
    title: "الفاتورة والدفع",
    items: [
      { keys: ["F4"], description: "الانتقال إلى مبلغ الدفع" },
      { keys: ["F6"], description: "الانتقال إلى الملاحظات" },
      { keys: ["F7"], description: "مسح الفاتورة الحالية" },
      { keys: ["F9"], description: "إتمام البيع" },
      { keys: ["Ctrl", "Enter"], description: "إتمام البيع من أي حقل" },
      {
        keys: ["Ctrl", "1"],
        description: "طريقة الدفع: كاش",
      },
      {
        keys: ["Ctrl", "2"],
        description: "طريقة الدفع: فيزا",
      },
      {
        keys: ["Ctrl", "3"],
        description: "طريقة الدفع: آجل",
      },
      {
        keys: ["Ctrl", "4"],
        description: "طريقة الدفع: مختلط",
      },
    ],
  },
  {
    title: "أثناء تعديل الكميات",
    items: [
      {
        keys: ["Enter"],
        description: "تثبيت القيمة والعودة إلى البحث لمسح الصنف التالي",
      },
      { keys: ["F1"], description: "إظهار أو إخفاء هذه القائمة" },
    ],
  },
];

export function ShortcutsHelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader className="text-right">
          <DialogTitle className="flex items-center justify-start gap-2">
            <Keyboard className="size-5 text-primary" />
            اختصارات لوحة المفاتيح
          </DialogTitle>
          <DialogDescription>
            تعمل الاختصارات داخل شاشة نقطة البيع عندما لا تكون هناك نافذة مفتوحة.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[65vh] space-y-5 overflow-y-auto pe-1">
          {POS_SHORTCUTS.map((group) => (
            <section key={group.title} className="space-y-2">
              <h3 className="text-sm font-semibold text-foreground">
                {group.title}
              </h3>
              <div className="divide-y divide-border rounded-xl border">
                {group.items.map((item) => (
                  <div
                    key={`${group.title}-${item.keys.join("+")}-${item.description}`}
                    className="flex items-center justify-between gap-4 px-3 py-2.5"
                  >
                    <span className="text-sm text-muted-foreground">
                      {item.description}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((key, index) => (
                        <span key={`${key}-${index}`} className="flex items-center gap-1">
                          {index > 0 ? (
                            <span className="text-xs text-muted-foreground">+</span>
                          ) : null}
                          <kbd className="rounded-md border bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground shadow-sm">
                            {key}
                          </kbd>
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
