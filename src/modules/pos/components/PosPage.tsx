import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Card, CardContent } from "@/components/ui/card";
import { CatalogPanel } from "@/modules/pos/components/CatalogPanel";
import { CartTable } from "@/modules/pos/components/CartTable";
import { CustomerPanel } from "@/modules/pos/components/CustomerPanel";
import { InvoiceActionsPanel } from "@/modules/pos/components/InvoiceActionsPanel";
import { InvoiceItemAdjustDialog } from "@/modules/pos/components/InvoiceItemAdjustDialog";
import {
  InvoiceSuccessDialog,
  type SaleInvoiceSuccess,
} from "@/modules/pos/InvoiceSuccessDialog";
import { PaymentPanel } from "@/modules/pos/components/PaymentPanel";
import { TotalsPanel } from "@/modules/pos/components/TotalsPanel";
import {
  ensureCashPaidAtLeastTotal,
  shouldSyncCashPaidToTotal,
} from "@/modules/pos/paymentRules";
import {
  findItemByBarcode,
  generateInvoicePdf,
  getInvoicePrintData,
  openWhatsappWithInvoice,
} from "@/modules/pos/api";
import type { Customer } from "@/modules/parties/types";
import type { Item } from "@/modules/items/types";
import { isLikelyBarcode, sanitizeBarcode } from "@/modules/items/barcode";
import { parseAppError } from "@/modules/items/utils";
import { ItemFormDialog } from "@/modules/items/ItemFormDialog";
import { PrintBarcodeDialog } from "@/modules/items/PrintBarcodeDialog";
import {
  useCreateSaleInvoice,
  useCustomerSearch,
  usePosCategories,
  usePosItems,
} from "@/modules/pos/hooks";
import type { PaymentMethod } from "@/modules/pos/types";
import { buildSalePayload } from "@/modules/pos/utils";
import { useBarcodeScanner } from "@/shared/hooks/useBarcodeScanner";
import { useDebouncedValue } from "@/shared/hooks/useDebouncedValue";
import { buildInvoicePrintHtml } from "@/modules/sales/invoicePrint";
import { useInvalidate } from "@/shared/hooks/useInvalidate";
import { useHotkeys, type HotkeyBinding } from "@/shared/hooks/useHotkeys";
import { ShortcutsHelpDialog } from "@/shared/components/ShortcutsHelpDialog";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { formatEGP } from "@/shared/utils/money";
import { printHtml } from "@/shared/utils/printHtml";
import { useCartStore } from "@/store/cartSlice";
import { useSessionStore, type Session } from "@/store/sessionSlice";
import { Button } from "@/components/ui/button";
import { OpenSessionDialog } from "@/modules/sessions/OpenSessionDialog";

export default function PosPage() {
  const activeSession = useSessionStore((state) => state.activeSession);

  return activeSession ? (
    <PosWorkspace session={activeSession} />
  ) : (
    <NoActiveSessionView />
  );
}

function NoActiveSessionView() {
  const [openSessionDialogOpen, setOpenSessionDialogOpen] = useState(false);

  return (
    <div className="flex flex-col items-center justify-center h-full gap-6 text-center">
      <div className="text-7xl">🔒</div>
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">لا توجد وردية مفتوحة</h2>
        <p className="text-muted-foreground text-lg">
          يجب فتح وردية للبدء في تسجيل المبيعات
        </p>
      </div>
      <Button
        size="lg"
        className="px-8"
        onClick={() => setOpenSessionDialogOpen(true)}
      >
        ⚡ بدء وردية جديدة
      </Button>
      <OpenSessionDialog
        open={openSessionDialogOpen}
        onOpenChange={setOpenSessionDialogOpen}
      />
    </div>
  );
}

function PosWorkspace({ session }: { session: Session }) {
  const invalidate = useInvalidate();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const customerInputRef = useRef<HTMLInputElement | null>(null);
  const cashAmountInputRef = useRef<HTMLInputElement | null>(null);
  const cardAmountInputRef = useRef<HTMLInputElement | null>(null);
  const notesInputRef = useRef<HTMLInputElement | null>(null);
  const itemClickTimeoutRef = useRef<number | null>(null);
  // A scanner may commit via the idle timer and then deliver its Enter suffix.
  // Remember the last barcode the scanner handled so a stray Enter in the
  // search box cannot add the same item a second time.
  const lastScanRef = useRef<{ barcode: string; at: number }>({
    barcode: "",
    at: 0,
  });

  const cartItems = useCartStore((state) => state.items);
  const customerId = useCartStore((state) => state.customerId);
  const customerName = useCartStore((state) => state.customerName);
  const globalDiscountMillieme = useCartStore(
    (state) => state.globalDiscountMillieme,
  );
  const paymentMethod = useCartStore((state) => state.paymentMethod);
  const paidCashMillieme = useCartStore((state) => state.paidCashMillieme);
  const paidCashManuallySet = useCartStore(
    (state) => state.paidCashManuallySet,
  );
  const paidCardMillieme = useCartStore((state) => state.paidCardMillieme);
  const notes = useCartStore((state) => state.notes);
  const subtotalMillieme = useCartStore((state) => state.subtotalMillieme());
  const totalDiscountMillieme = useCartStore((state) =>
    state.totalDiscountMillieme(),
  );
  const totalMillieme = useCartStore((state) => state.totalMillieme());
  const changeMillieme = useCartStore((state) => state.changeMillieme());

  const addItem = useCartStore((state) => state.addItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const updateQty = useCartStore((state) => state.updateQty);
  const updateLineDiscountPercent = useCartStore(
    (state) => state.updateLineDiscountPercent,
  );
  const updateLineUnitPrice = useCartStore(
    (state) => state.updateLineUnitPrice,
  );
  const setGlobalDiscount = useCartStore((state) => state.setGlobalDiscount);
  const setCustomer = useCartStore((state) => state.setCustomer);
  const clearCustomer = useCartStore((state) => state.clearCustomer);
  const setPaymentMethod = useCartStore((state) => state.setPaymentMethod);
  const setPaidCashAmount = useCartStore((state) => state.setPaidCashAmount);
  const setPaidCardAmount = useCartStore((state) => state.setPaidCardAmount);
  const setNotes = useCartStore((state) => state.setNotes);
  const clearCart = useCartStore((state) => state.clearCart);

  const [search, setSearch] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(
    null,
  );
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null,
  );
  const [adjustedItem, setAdjustedItem] = useState<Item | null>(null);
  const [isAdjustDialogOpen, setIsAdjustDialogOpen] = useState(false);
  const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] = useState(false);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [quickAddBarcode, setQuickAddBarcode] = useState<string | null>(null);
  const [printingItem, setPrintingItem] = useState<Item | null>(null);
  const [successInvoice, setSuccessInvoice] =
    useState<SaleInvoiceSuccess | null>(null);
  const [whatsappPdfPath, setWhatsappPdfPath] = useState<string | null>(null);
  const [whatsappLoading, setWhatsappLoading] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 150);
  const debouncedCustomerSearch = useDebouncedValue(customerSearch, 150);

  const focusSearchInput = () => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  const focusAndSelect = (target: { current: HTMLInputElement | null }) => {
    target.current?.focus();
    target.current?.select();
  };

  const handlePrintInvoice = async () => {
    if (!successInvoice) {
      return;
    }

    try {
      const data = await getInvoicePrintData(successInvoice.id);
      printHtml(buildInvoicePrintHtml(data));
      toast.success("جاري الطباعة...");
    } catch (error) {
      toast.error(parseAppError(error).message_ar);
    }
  };

  const handleSendWhatsapp = async () => {
    if (!successInvoice) {
      return;
    }

    setWhatsappLoading(true);

    try {
      const pdfPath = await generateInvoicePdf(successInvoice.id);
      setWhatsappPdfPath(pdfPath);
      toast.success(`تم حفظ الفاتورة في: ${pdfPath}`);

      await openWhatsappWithInvoice({
        invoiceId: successInvoice.id,
        invoiceNumber: successInvoice.invoice_number,
      });

      toast.success("تم فتح واتساب، اختر جهة الاتصال ثم أرفق ملف PDF");
    } catch (error) {
      toast.error(parseAppError(error).message_ar);
    } finally {
      setWhatsappLoading(false);
    }
  };

  useEffect(() => {
    focusSearchInput();
  }, []);

  useEffect(() => {
    return () => {
      if (itemClickTimeoutRef.current !== null) {
        window.clearTimeout(itemClickTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      shouldSyncCashPaidToTotal({
        paymentMethod,
        paidCashMillieme,
        totalMillieme,
        paidCashManuallySet,
      })
    ) {
      setPaidCashAmount(totalMillieme);
    }
  }, [
    paidCashManuallySet,
    paidCashMillieme,
    paymentMethod,
    setPaidCashAmount,
    totalMillieme,
  ]);

  useEffect(() => {
    if (!customerId) {
      setSelectedCustomer(null);
      setCustomerSearch("");
    }
  }, [customerId]);

  const notifyUnknownBarcode = (barcode: string) => {
    toast.error("الباركود غير موجود في النظام", {
      description: `الباركود: ${barcode}`,
      duration: 10000,
      action: {
        label: "إضافة صنف",
        onClick: () => setQuickAddBarcode(barcode),
      },
    });
  };

  const addScannedItem = (item: Item) => {
    addItem(item);
    setSearch("");
    focusSearchInput();
    toast.success(`تمت إضافة ${item.name_ar}`, {
      id: "pos-scan",
      duration: 1200,
    });

    if (item.current_stock <= 0) {
      toast.warning("تنبيه: رصيد هذا الصنف صفر", { id: "pos-scan-stock" });
    }
  };

  const handleBarcodeScan = async (rawBarcode: string) => {
    const barcode = sanitizeBarcode(rawBarcode);
    if (!barcode) {
      return;
    }

    // Mark the scan before awaiting so any trailing Enter is deduplicated.
    lastScanRef.current = { barcode, at: Date.now() };

    try {
      const item = await findItemByBarcode(barcode);
      addScannedItem(item);
    } catch (error) {
      const appError = parseAppError(error);

      if (appError.code === "NOT_FOUND") {
        notifyUnknownBarcode(barcode);
        return;
      }

      toast.error(appError.message_ar);
    }
  };

  const isScannerEnabled =
    !successInvoice &&
    !isAdjustDialogOpen &&
    quickAddBarcode === null &&
    printingItem === null &&
    !isShortcutsHelpOpen;

  useBarcodeScanner((barcode) => {
    void handleBarcodeScan(barcode);
  }, isScannerEnabled);

  const categoriesQuery = usePosCategories();
  const itemsQuery = usePosItems(debouncedSearch, selectedCategoryId);
  const customersQuery = useCustomerSearch(debouncedCustomerSearch);
  const createSaleMutation = useCreateSaleInvoice();

  const items = itemsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const customerResults = customersQuery.data ?? [];

  const handleSearchSubmit = (rawValue: string) => {
    const value = sanitizeBarcode(rawValue);
    if (!value) {
      return;
    }

    // Ignore an Enter that is really the scanner's suffix arriving just after
    // the idle timer already processed this barcode.
    const lastScan = lastScanRef.current;
    if (lastScan.barcode === value && Date.now() - lastScan.at < 400) {
      return;
    }

    const exact = items.find((item) => item.barcode === value);
    if (exact) {
      addScannedItem(exact);
      return;
    }

    // The list query is debounced, so a fast scan may hit Enter before the
    // result arrives. Look the barcode up directly.
    if (isLikelyBarcode(value)) {
      void handleBarcodeScan(value);
      return;
    }

    if (items.length === 1) {
      addScannedItem(items[0]);
    }
  };
  const selectedCustomerBalanceMillieme =
    selectedCustomer?.balance_millieme ?? 0;
  const deferredPaidNowMillieme =
    paymentMethod === "deferred" ? paidCashMillieme + paidCardMillieme : 0;
  const deferredRemainingMillieme =
    paymentMethod === "deferred"
      ? Math.max(totalMillieme - deferredPaidNowMillieme, 0)
      : 0;
  // How the selected customer's balance changes after this sale.
  //  - deferred: total - paidNow (positive = owes us, negative = store credit)
  //  - cash overpayment: the excess becomes store credit (negative)
  let customerBalanceDeltaMillieme: number | null = null;
  if (selectedCustomer) {
    if (paymentMethod === "deferred") {
      customerBalanceDeltaMillieme = totalMillieme - deferredPaidNowMillieme;
    } else if (paymentMethod === "cash" && paidCashMillieme > totalMillieme) {
      customerBalanceDeltaMillieme = totalMillieme - paidCashMillieme;
    }
  }
  const projectedCustomerBalanceMillieme =
    customerBalanceDeltaMillieme !== null
      ? selectedCustomerBalanceMillieme + customerBalanceDeltaMillieme
      : null;

  const isCartEmpty = cartItems.length === 0;
  const requiresCustomer = paymentMethod === "deferred";
  const isSubmitDisabled =
    isCartEmpty ||
    createSaleMutation.isPending ||
    (requiresCustomer && customerId === null);

  const paymentMethodLabel = useMemo(
    () =>
      ({
        cash: "كاش",
        card: "فيزا",
        deferred: "آجل",
        split: "دفع مختلط",
      }) satisfies Record<PaymentMethod, string>,
    [],
  );

  const handleSelectCustomer = (customer: Customer) => {
    setSelectedCustomer(customer);
    setCustomer(customer.id, customer.name);
    setCustomerSearch(customer.name);
    // Re-arm the scanner checkout flow: the next keystrokes should scan items.
    focusSearchInput();
  };

  const handleClearCustomer = () => {
    clearCustomer();
    setSelectedCustomer(null);
    setCustomerSearch("");
  };

  const handleAddItem = (item: Item) => {
    addItem(item);
    focusSearchInput();
  };

  const handleItemCardClick = (item: Item) => {
    if (itemClickTimeoutRef.current !== null) {
      window.clearTimeout(itemClickTimeoutRef.current);
    }

    itemClickTimeoutRef.current = window.setTimeout(() => {
      handleAddItem(item);
      itemClickTimeoutRef.current = null;
    }, 180);
  };

  const handleItemCardDoubleClick = (item: Item) => {
    if (itemClickTimeoutRef.current !== null) {
      window.clearTimeout(itemClickTimeoutRef.current);
      itemClickTimeoutRef.current = null;
    }

    setAdjustedItem(item);
    setIsAdjustDialogOpen(true);
  };

  const handleConfirmAdjustedItem = ({
    unitPriceMillieme,
    discountPercent,
  }: {
    unitPriceMillieme: number;
    discountPercent: number;
  }) => {
    if (!adjustedItem) {
      return;
    }

    addItem(adjustedItem, {
      unitPriceMillieme,
      discountPercent,
    });
    setAdjustedItem(null);
    focusSearchInput();
  };

  // The Tauri webview auto-accepts window.confirm, so ask through our own
  // dialog — otherwise F7 would wipe the invoice with no prompt.
  const handleClearInvoice = () => {
    setIsClearConfirmOpen(true);
  };

  const confirmClearInvoice = () => {
    setIsClearConfirmOpen(false);

    if (itemClickTimeoutRef.current !== null) {
      window.clearTimeout(itemClickTimeoutRef.current);
      itemClickTimeoutRef.current = null;
    }

    clearCart();
    setSelectedCustomer(null);
    setCustomerSearch("");
    setSearch("");
    setWhatsappLoading(false);
    setWhatsappPdfPath(null);
    focusSearchInput();
  };

  const handleNewInvoice = () => {
    if (itemClickTimeoutRef.current !== null) {
      window.clearTimeout(itemClickTimeoutRef.current);
      itemClickTimeoutRef.current = null;
    }

    clearCart();
    setSelectedCustomer(null);
    setCustomerSearch("");
    setSearch("");
    setSuccessInvoice(null);
    setWhatsappLoading(false);
    setWhatsappPdfPath(null);
    focusSearchInput();
  };

  const handleSubmitSale = async () => {
    if (createSaleMutation.isPending) {
      return;
    }

    if (isCartEmpty) {
      toast.error("أضف أصنافًا أولًا قبل إتمام البيع");
      return;
    }

    if (paymentMethod === "deferred" && customerId === null) {
      toast.error("اختيار العميل مطلوب للبيع الآجل");
      return;
    }

    if (paymentMethod === "cash" && paidCashMillieme < totalMillieme) {
      toast.error("المبلغ المدفوع أقل من إجمالي الفاتورة");
      return;
    }

    if (paymentMethod === "card" && paidCardMillieme !== totalMillieme) {
      toast.error("مبلغ الفيزا يجب أن يساوي إجمالي الفاتورة");
      return;
    }

    if (
      paymentMethod === "deferred" &&
      paidCashMillieme + paidCardMillieme > totalMillieme
    ) {
      toast.error("المبلغ المدفوع أكبر من إجمالي الفاتورة");
      return;
    }

    if (
      paymentMethod === "split" &&
      paidCashMillieme + paidCardMillieme !== totalMillieme
    ) {
      toast.error("يجب أن يساوي الدفع المختلط إجمالي الفاتورة");
      return;
    }

    const payload = buildSalePayload({
      sessionId: session.id,
      customerId,
      paymentMethod,
      globalDiscountMillieme,
      paidCashMillieme,
      paidCardMillieme,
      notes,
      items: cartItems,
    });

    await createSaleMutation.mutateAsync(payload, {
      onSuccess: async (invoice) => {
        setSuccessInvoice(invoice);
        await invalidate(["pos-items"], ["items"], ["customers"], ["dashboard"]);
      },
      onError: (error) => {
        toast.error(parseAppError(error).message_ar);
      },
    });
  };

  const hasBlockingDialog =
    Boolean(successInvoice) ||
    isAdjustDialogOpen ||
    isClearConfirmOpen ||
    quickAddBarcode !== null ||
    printingItem !== null;
  const shortcutsEnabled = !hasBlockingDialog;
  const shortcutsActive = shortcutsEnabled && !isShortcutsHelpOpen;

  const submitSaleShortcut = () => {
    if (isCartEmpty) {
      toast.error("أضف أصنافًا أولًا قبل إتمام البيع");
      return;
    }

    void handleSubmitSale();
  };

  const shortcutBindings: HotkeyBinding[] = [
    {
      key: "F1",
      allowInInput: true,
      enabled: shortcutsEnabled,
      handler: () => setIsShortcutsHelpOpen((current) => !current),
    },
    {
      key: "F2",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: focusSearchInput,
    },
    {
      key: "F3",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => focusAndSelect(customerInputRef),
    },
    {
      key: "F4",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () =>
        focusAndSelect(
          paymentMethod === "card" ? cardAmountInputRef : cashAmountInputRef,
        ),
    },
    {
      key: "F6",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => focusAndSelect(notesInputRef),
    },
    {
      key: "F7",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: handleClearInvoice,
    },
    {
      key: "F9",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: submitSaleShortcut,
    },
    {
      key: "Enter",
      ctrl: true,
      allowInInput: true,
      enabled: shortcutsActive,
      handler: submitSaleShortcut,
    },
    {
      key: "1",
      ctrl: true,
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => setPaymentMethod("cash"),
    },
    {
      key: "2",
      ctrl: true,
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => setPaymentMethod("card"),
    },
    {
      key: "3",
      ctrl: true,
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => setPaymentMethod("deferred"),
    },
    {
      key: "4",
      ctrl: true,
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => setPaymentMethod("split"),
    },
    {
      key: "Escape",
      allowInInput: true,
      enabled: shortcutsActive,
      handler: () => {
        if (!search.trim()) {
          return;
        }

        setSearch("");
        focusSearchInput();
      },
    },
  ];

  useHotkeys(shortcutBindings, shortcutsEnabled);

  return (
    <>
      <div className="min-h-[calc(100vh-81px)] p-4 lg:h-[calc(100vh-81px)] lg:overflow-hidden lg:p-6">
        <div className="flex h-full min-h-0 flex-col gap-4 lg:flex-row-reverse">
          <CatalogPanel
            searchInputRef={searchInputRef}
            search={search}
            onSearchChange={setSearch}
            categories={categories}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={setSelectedCategoryId}
            items={items}
            isLoading={itemsQuery.isLoading}
            onItemClick={handleItemCardClick}
            onItemDoubleClick={handleItemCardDoubleClick}
            onSubmitSearch={handleSearchSubmit}
            onShowShortcuts={() => setIsShortcutsHelpOpen(true)}
          />

          <Card className="flex min-h-[70vh] flex-col lg:h-full lg:min-h-0 lg:basis-[55%]">
            <CardContent className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
              <CartTable
                items={cartItems}
                onUpdateQty={updateQty}
                onUpdateLineDiscountPercent={updateLineDiscountPercent}
                onUpdateLineUnitPrice={updateLineUnitPrice}
                onRemoveItem={removeItem}
                onRequestSearchFocus={focusSearchInput}
              />

              <TotalsPanel
                subtotalMillieme={subtotalMillieme}
                globalDiscountMillieme={globalDiscountMillieme}
                totalMillieme={totalMillieme}
                totalDiscountMillieme={totalDiscountMillieme}
                onSetGlobalDiscount={setGlobalDiscount}
              />

              <CustomerPanel
                customerSearch={customerSearch}
                customerId={customerId}
                onCustomerSearchChange={(value) => {
                  setCustomerSearch(value);
                  if (customerId && value !== customerName) {
                    clearCustomer();
                    setSelectedCustomer(null);
                  }
                }}
                onClearCustomer={handleClearCustomer}
                onSelectCustomer={handleSelectCustomer}
                customers={customerResults}
                showResults={
                  customersQuery.isSuccess &&
                  customerSearch.trim() !== "" &&
                  !customerId
                }
                selectedCustomer={selectedCustomer}
                inputRef={customerInputRef}
              />

              <PaymentPanel
                paymentMethod={paymentMethod}
                paymentMethodLabel={paymentMethodLabel}
                onSetPaymentMethod={setPaymentMethod}
                totalMillieme={totalMillieme}
                paidCashMillieme={paidCashMillieme}
                paidCardMillieme={paidCardMillieme}
                changeMillieme={changeMillieme}
                deferredRemainingMillieme={deferredRemainingMillieme}
                projectedCustomerBalanceMillieme={
                  projectedCustomerBalanceMillieme
                }
                onSetPaidCashAmount={(amount) =>
                  setPaidCashAmount(amount, {
                    manual: amount !== totalMillieme,
                  })
                }
                onSetPaidCardAmount={setPaidCardAmount}
                onEnsureCashPaidAtLeastTotal={ensureCashPaidAtLeastTotal}
                cashInputRef={cashAmountInputRef}
                cardInputRef={cardAmountInputRef}
              />

              <InvoiceActionsPanel
                notes={notes}
                onNotesChange={setNotes}
                isSubmitDisabled={isSubmitDisabled}
                isSubmitting={createSaleMutation.isPending}
                totalLabel={formatEGP(totalMillieme)}
                onSubmit={() => void handleSubmitSale()}
                onClear={handleClearInvoice}
                notesInputRef={notesInputRef}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <InvoiceSuccessDialog
        open={Boolean(successInvoice)}
        invoice={successInvoice}
        onOpenChange={(open) => {
          if (!open) {
            setSuccessInvoice(null);
            setWhatsappLoading(false);
            setWhatsappPdfPath(null);
            focusSearchInput();
          }
        }}
        onPrint={() => void handlePrintInvoice()}
        onWhatsapp={() => void handleSendWhatsapp()}
        onNewInvoice={handleNewInvoice}
        whatsappLoading={whatsappLoading}
        pdfPath={whatsappPdfPath}
      />

      <InvoiceItemAdjustDialog
        open={isAdjustDialogOpen}
        item={adjustedItem}
        onOpenChange={(open) => {
          setIsAdjustDialogOpen(open);
          if (!open) {
            setAdjustedItem(null);
          }
        }}
        onConfirm={handleConfirmAdjustedItem}
      />

      <ShortcutsHelpDialog
        open={isShortcutsHelpOpen}
        onOpenChange={setIsShortcutsHelpOpen}
      />

      <ConfirmDialog
        open={isClearConfirmOpen}
        onOpenChange={setIsClearConfirmOpen}
        title="مسح الفاتورة الحالية؟"
        description="سيتم حذف كل الأصناف المضافة إلى الفاتورة. لا يمكن التراجع عن هذا الإجراء."
        confirmLabel="مسح الفاتورة"
        destructive
        onConfirm={confirmClearInvoice}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focusSearchInput();
        }}
      />

      <ItemFormDialog
        open={quickAddBarcode !== null}
        initialBarcode={quickAddBarcode ?? ""}
        onOpenChange={(open) => {
          if (!open) {
            setQuickAddBarcode(null);
            focusSearchInput();
          }
        }}
        onCreated={(created) => {
          addScannedItem(created);
        }}
        onPrintBarcode={setPrintingItem}
      />

      <PrintBarcodeDialog
        item={printingItem}
        open={printingItem !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPrintingItem(null);
            focusSearchInput();
          }
        }}
      />
    </>
  );
}
