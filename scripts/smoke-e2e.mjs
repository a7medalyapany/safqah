// Full click-through smoke test of the production bundle.
//
// The desktop shell cannot run in this environment (no Rust/WebKit/display),
// so this serves `dist/` and replaces Tauri IPC with a small stateful backend.
// A barcode scanner is a keyboard-wedge device: it "types" the code quickly and
// usually presses Enter. `keyboard.type(..., { delay: 2 })` reproduces that.

import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4189;
const BASE = `http://127.0.0.1:${PORT}`;

function resolveHeadlessShell() {
  if (process.env.CHROMIUM_EXECUTABLE) {
    return process.env.CHROMIUM_EXECUTABLE;
  }

  const cacheRoot = path.join(process.env.HOME ?? "", ".cache/ms-playwright");
  if (existsSync(cacheRoot)) {
    const candidates = readdirSync(cacheRoot)
      .filter((entry) => entry.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();

    for (const entry of candidates) {
      const executable = path.join(
        cacheRoot,
        entry,
        "chrome-headless-shell-linux64",
        "chrome-headless-shell",
      );
      if (existsSync(executable)) return executable;
    }
  }

  return path.join(
    cacheRoot,
    "chromium_headless_shell-1223",
    "chrome-headless-shell-linux64",
    "chrome-headless-shell",
  );
}

const HEADLESS_SHELL = resolveHeadlessShell();

const seed = {
  categories: [{ id: 1, name_ar: "عام", created_at: "2026-01-01T00:00:00Z" }],
  items: [
    {
      id: 1,
      barcode: "6221000000011",
      name_ar: "صنف تجريبي",
      name_en: null,
      category_id: 1,
      buy_price_millieme: 5000,
      sell_price_millieme: 7500,
      color: null,
      size: null,
      unit: "قطعة",
      min_stock: 0,
      current_stock: 25,
      supplier_id: null,
      image_path: null,
      is_active: 1,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: 2,
      barcode: "6221000000028",
      name_ar: "صنف ثانٍ",
      name_en: null,
      category_id: 1,
      buy_price_millieme: 9000,
      sell_price_millieme: 12500,
      color: null,
      size: null,
      unit: "قطعة",
      min_stock: 0,
      current_stock: 10,
      supplier_id: null,
      image_path: null,
      is_active: 1,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  customers: [
    {
      id: 1,
      name: "أحمد علي",
      phone: "01000000000",
      address: null,
      balance_millieme: 0,
      credit_limit_millieme: 0,
      notes: null,
      is_active: 1,
      created_at: "2026-01-01T00:00:00Z",
    },
  ],
  invoices: [],
  settings: { shop_name: "سوبر ماركت الاختبار" },
  nextItemId: 3,
  nextInvoiceId: 1,
};

const TAURI_STUB = `
  window.__INVOKES__ = [];
  window.__SEED__ = ${JSON.stringify(seed)};

  const db = JSON.parse(JSON.stringify(window.__SEED__));
  const now = () => new Date().toISOString();
  const notFound = (what) =>
    Promise.reject({
      code: "NOT_FOUND",
      message_ar: what + " غير موجود",
      message_en: what + " not found",
    });
  const duplicateBarcode = () =>
    Promise.reject({
      code: "DUPLICATE_BARCODE",
      message_ar: "هذا الباركود مسجل لصنف آخر",
      message_en: "Barcode already exists",
    });

  window.__TAURI_INTERNALS__ = {
    transformCallback: (cb) => cb,
    invoke: (cmd, args = {}) => {
      window.__INVOKES__.push({ cmd, args });

      switch (cmd) {
        case "get_current_user":
          return Promise.resolve({
            id: 1,
            name: "مدير الاختبار",
            username: "admin",
            role: "admin",
            is_active: 1,
            created_at: "2024-01-01",
          });
        case "is_first_launch":
          return Promise.resolve(false);
        case "get_active_session":
          return Promise.resolve({
            id: 7,
            cashier_id: 1,
            opened_at: "2026-01-01T09:00:00Z",
            closed_at: null,
            opening_cash_millieme: 0,
            closing_cash_millieme: 0,
            status: "open",
            notes: null,
          });
        case "list_categories":
          return Promise.resolve(db.categories);
        case "list_items":
        case "search_items": {
          const term = String(args.query ?? args.search ?? "").trim().toLowerCase();
          let rows = db.items.filter((item) => item.is_active === 1);
          if (term) {
            rows = rows.filter(
              (item) =>
                item.name_ar.toLowerCase().includes(term) ||
                (item.barcode || "").includes(term),
            );
          }
          if (args.categoryId) {
            rows = rows.filter((item) => item.category_id === args.categoryId);
          }
          return Promise.resolve(rows);
        }
        case "get_item_by_barcode": {
          const found = db.items.find(
            (item) => item.barcode === args.barcode && item.is_active === 1,
          );
          return found ? Promise.resolve(found) : notFound("الصنف");
        }
        case "create_item": {
          const payload = args.payload || {};
          if (
            payload.barcode &&
            db.items.some((item) => item.barcode === payload.barcode)
          ) {
            return duplicateBarcode();
          }
          const created = {
            id: db.nextItemId++,
            barcode: payload.barcode ?? null,
            name_ar: payload.name_ar,
            name_en: null,
            category_id: payload.category_id ?? null,
            buy_price_millieme: payload.buy_price_millieme ?? 0,
            sell_price_millieme: payload.sell_price_millieme ?? 0,
            color: null,
            size: null,
            unit: payload.unit ?? "قطعة",
            min_stock: payload.min_stock ?? 0,
            current_stock: payload.current_stock ?? 0,
            supplier_id: null,
            image_path: null,
            is_active: 1,
            created_at: now(),
            updated_at: now(),
          };
          db.items.push(created);
          return Promise.resolve(created);
        }
        case "update_item": {
          const item = db.items.find((entry) => entry.id === args.id);
          if (!item) return notFound("الصنف");
          const payload = args.payload || {};
          if (
            payload.barcode &&
            db.items.some(
              (entry) =>
                entry.id !== item.id && entry.barcode === payload.barcode,
            )
          ) {
            return duplicateBarcode();
          }
          Object.assign(item, payload, { updated_at: now() });
          return Promise.resolve(item);
        }
        case "delete_item": {
          const item = db.items.find((entry) => entry.id === args.id);
          if (item) item.is_active = 0;
          return Promise.resolve(true);
        }
        case "get_item_movements":
          return Promise.resolve([]);
        case "list_customers": {
          const term = String(args.search ?? "").trim().toLowerCase();
          const rows = db.customers.filter(
            (customer) =>
              !term || customer.name.toLowerCase().includes(term),
          );
          return Promise.resolve(rows);
        }
        case "create_sale_invoice": {
          const payload = args.payload || {};
          const subtotal = (payload.items || []).reduce(
            (sum, line) =>
              sum +
              line.unitPriceMillieme * line.qty -
              (line.discountMillieme || 0),
            0,
          );
          const total = Math.max(
            0,
            subtotal - (payload.globalDiscountMillieme || 0),
          );
          const paid = payload.paidMillieme || 0;
          const invoice = {
            id: db.nextInvoiceId,
            invoice_number: "INV-" + db.nextInvoiceId,
            subtotal_millieme: subtotal,
            discount_millieme: payload.globalDiscountMillieme || 0,
            total_millieme: total,
            paid_millieme: paid,
            status: paid >= total ? "paid" : "deferred",
          };
          db.nextInvoiceId += 1;
          db.invoices.push({ invoice, payload });
          return Promise.resolve(invoice);
        }
        case "list_invoices":
          return Promise.resolve(db.invoices.map((entry) => entry.invoice));
        case "get_invoice_stats":
          return Promise.resolve({
            total_invoices: db.invoices.length,
            total_sales_millieme: 0,
            total_returns_millieme: 0,
            deferred_millieme: 0,
          });
        case "get_settings":
          return Promise.resolve(db.settings);
        case "update_settings":
          return Promise.resolve(true);
        case "get_label_printer_list":
          return Promise.resolve(["Test Label Printer"]);
        default:
          return Promise.resolve(null);
      }
    },
  };
  window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: "windows" };
  localStorage.setItem("safqah.auth.token", "verify-token");
`;

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        if ((await fetch(url)).ok) return resolve();
      } catch {
        /* not up yet */
      }
      if (Date.now() - start > timeoutMs) {
        return reject(new Error("vite preview did not start in time"));
      }
      setTimeout(tick, 250);
    };
    tick();
  });
}

const failures = [];
function check(label, condition, detail = "") {
  console.log(`${condition ? "✓" : "✗"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures.push(label);
}

async function main() {
  if (!existsSync(path.join(ROOT, "dist", "index.html"))) {
    console.error("✗ dist/index.html not found — run the build first.");
    process.exit(2);
  }

  const preview = spawn(
    "npx",
    ["vite", "preview", "--port", String(PORT), "--strictPort"],
    { cwd: ROOT, stdio: "ignore" },
  );

  let browser;
  try {
    await waitForServer(BASE);
    browser = await chromium.launch({
      executablePath: HEADLESS_SHELL,
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1500, height: 1000 },
    });
    await context.addInitScript(TAURI_STUB);

    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    // =====================================================================
    // 1. App boots and all main routes are reachable from the sidebar
    // =====================================================================
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "نقطة البيع" }).waitFor({
      state: "visible",
      timeout: 10000,
    });
    check("app boots to the dashboard with the sidebar", true);

    await page.getByRole("link", { name: "الأصناف" }).click();
    await page.getByText("إدارة الأصناف").waitFor({ timeout: 10000 });
    check("sidebar navigates to Items", true);

    // =====================================================================
    // 2. Create a product without a barcode, generate one, print labels
    // =====================================================================
    await page.getByRole("button", { name: "إضافة صنف جديد" }).click();
    await page.waitForTimeout(300);
    const barcodeFocused = await page.evaluate(
      () =>
        document.activeElement?.tagName === "INPUT" &&
        document.activeElement.getAttribute("dir") === "ltr",
    );
    check("new-item dialog arms the barcode field", barcodeFocused);

    await page.getByRole("button", { name: "توليد" }).click();
    await page.waitForTimeout(400);
    const generatedBarcode = await page
      .locator('input[dir="ltr"]')
      .first()
      .inputValue();
    check(
      "generate creates a valid internal EAN-13",
      /^2\d{12}$/.test(generatedBarcode),
      generatedBarcode,
    );

    await page.getByLabel("اسم الصنف *").fill("شيبسي تجريبي");
    await page.getByLabel("سعر الشراء *").fill("3");
    await page.getByLabel("سعر البيع *").fill("5");
    await page.getByLabel("الكمية الحالية").fill("50");
    await page.getByLabel("الحد الأدنى للمخزون").fill("5");
    await page.getByRole("button", { name: "إضافة الصنف" }).click();

    await page.getByText("تم إضافة الصنف بنجاح").waitFor({ timeout: 5000 });
    check("product saves successfully", true);

    // Print label straight from the success toast.
    await page.getByRole("button", { name: "طباعة الباركود" }).click();
    await page.getByText("طباعة باركود — شيبسي تجريبي").waitFor({
      timeout: 5000,
    });
    await page.getByRole("button", { name: /طباعة 1 ملصق/ }).click();

    const labelMarkup = await page.evaluate(async () => {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        for (const frame of document.querySelectorAll("iframe")) {
          const body = frame.contentDocument?.body?.innerHTML ?? "";
          if (body.includes("<svg")) {
            return { svg: true, remote: body.includes("tec-it.com") };
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return null;
    });
    check(
      "label print renders local SVG (offline)",
      labelMarkup?.svg === true && labelMarkup?.remote === false,
      JSON.stringify(labelMarkup),
    );

    await page.locator("tbody tr", { hasText: "شيبسي تجريبي" }).waitFor({
      timeout: 5000,
    });
    check("new product appears in the items table", true);

    // =====================================================================
    // 3. Scanner simulation on the Items page (keyboard wedge, no Enter)
    // =====================================================================
    await page.locator("body").click({ position: { x: 10, y: 10 } });
    await page.keyboard.type(generatedBarcode, { delay: 2 });
    await page.waitForTimeout(350);
    const itemsSearchValue = await page
      .getByPlaceholder("ابحث بالاسم أو الباركود...")
      .inputValue();
    check(
      "idle scanner filters the Items search",
      itemsSearchValue === generatedBarcode,
      itemsSearchValue,
    );

    // =====================================================================
    // 4. POS: scan to cart, rescan, idle scan, unknown → quick add
    // =====================================================================
    await page.getByRole("link", { name: "نقطة البيع" }).click();
    const posSearch = page.getByPlaceholder("ابحث بالاسم أو الباركود", {
      exact: true,
    });
    await posSearch.waitFor({ state: "visible", timeout: 10000 });
    check("POS opens with an active shift", true);

    const cartTable = () => page.locator("table").last();
    const cartRow = (name) =>
      cartTable().locator("tbody tr", { hasText: name }).first();

    // Known item, Enter suffix.
    await page.keyboard.type("6221000000011", { delay: 2 });
    await page.keyboard.press("Enter");
    await cartRow("صنف تجريبي").waitFor({ state: "visible", timeout: 5000 });
    check("scan with Enter adds the item to the cart", true);

    // Same barcode again → quantity 2.
    await page.keyboard.type("6221000000011", { delay: 2 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const qtyValue = await cartRow("صنف تجريبي")
      .locator('input[type="number"]')
      .first()
      .inputValue();
    check("rescan increments quantity", qtyValue === "2", qtyValue);

    // Known item, no Enter (idle commit).
    await page.keyboard.type("6221000000028", { delay: 2 });
    await page.waitForTimeout(700);
    check(
      "scanner without Enter adds via idle commit",
      (await cartRow("صنف ثانٍ").count()) > 0,
    );

    // Unknown barcode → quick-add dialog prefilled → auto-adds to cart.
    await page.keyboard.type("9998887776665", { delay: 2 });
    await page.keyboard.press("Enter");
    const quickAddAction = page
      .getByRole("button", { name: "إضافة صنف" })
      .first();
    await quickAddAction.waitFor({ state: "visible", timeout: 5000 });
    check("unknown barcode offers quick add", true);

    await quickAddAction.click();
    const quickBarcode = page.locator('input[dir="ltr"]').first();
    await quickBarcode.waitFor({ state: "visible", timeout: 5000 });
    check(
      "quick-add dialog is prefilled with the scanned barcode",
      (await quickBarcode.inputValue()) === "9998887776665",
      await quickBarcode.inputValue(),
    );

    await page.getByLabel("اسم الصنف *").fill("منتج مسح سريع");
    await page.getByLabel("سعر الشراء *").fill("2");
    await page.getByLabel("سعر البيع *").fill("4");
    await page.getByRole("button", { name: "إضافة الصنف" }).click();
    await cartRow("منتج مسح سريع").waitFor({
      state: "visible",
      timeout: 5000,
    });
    check("quick-added product lands in the cart", true);

    // =====================================================================
    // 5. Cashier shortcuts: customer, notes, payment method
    // =====================================================================
    await page.keyboard.press("F3");
    const customerInput = page.getByPlaceholder("اختر عميل (اختياري)");
    const f3Focused = await customerInput.evaluate(
      (element) => element === document.activeElement,
    );
    check("F3 focuses the customer search", f3Focused);

    await customerInput.fill("أحمد");
    await page.getByText("أحمد علي").last().click();
    await page.waitForTimeout(200);
    check(
      "selecting a customer returns focus to search",
      await page.evaluate(
        () =>
          document.activeElement?.getAttribute("placeholder") ===
          "ابحث بالاسم أو الباركود",
      ),
    );

    await page.keyboard.press("F6");
    const notesInput = page.getByPlaceholder("ملاحظات اختيارية");
    check(
      "F6 focuses the notes field",
      await notesInput.evaluate((element) => element === document.activeElement),
    );
    await notesInput.fill("ملاحظة اختبار");

    await page.keyboard.press("Control+2");
    await page.getByText("مبلغ الفيزا").waitFor({ timeout: 3000 });
    check("Ctrl+2 switches to card payment", true);
    await page.keyboard.press("Control+1");
    await page.getByText("المبلغ المدفوع").waitFor({ timeout: 3000 });
    check("Ctrl+1 switches back to cash", true);

    // =====================================================================
    // 6. Complete the sale with F9 and start a new invoice
    // =====================================================================
    await page.keyboard.press("F4");
    check(
      "F4 focuses the paid amount",
      await page.evaluate(
        () =>
          document.activeElement?.tagName === "INPUT" &&
          document.activeElement.getAttribute("type") === "number",
      ),
    );

    await page.keyboard.press("F9");
    await page.getByText("تم حفظ الفاتورة بنجاح ✓").waitFor({ timeout: 5000 });
    await page.getByText("رقم الفاتورة: INV-1").waitFor({ timeout: 3000 });
    check("F9 completes the sale and shows the invoice", true);

    await page.getByRole("button", { name: "فاتورة جديدة" }).click();
    await page.getByText("لا توجد أصناف — ابدأ بإضافة أصناف").waitFor({
      timeout: 5000,
    });
    check("new invoice clears the cart", true);

    // =====================================================================
    // 7. Help dialog + clear-invoice shortcut
    // =====================================================================
    await page.keyboard.press("F1");
    await page.getByText("اختصارات لوحة المفاتيح").first().waitFor({
      timeout: 3000,
    });
    check("F1 opens the shortcuts help", true);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    await page.keyboard.type("6221000000011", { delay: 2 });
    await page.keyboard.press("Enter");
    await cartRow("صنف تجريبي").waitFor({ state: "visible", timeout: 5000 });

    await page.keyboard.press("F7");
    await page
      .getByText("مسح الفاتورة الحالية؟")
      .waitFor({ state: "visible", timeout: 5000 });
    await page
      .getByRole("button", { name: "مسح الفاتورة", exact: true })
      .click();
    await page.getByText("لا توجد أصناف — ابدأ بإضافة أصناف").waitFor({
      timeout: 5000,
    });
    check("F7 clears the invoice after an in-app confirmation", true);

    // =====================================================================
    // 8. Invocation + crash checks
    // =====================================================================
    const invokes = await page.evaluate(() => window.__INVOKES__);
    const barcodeLookups = invokes.filter(
      (entry) =>
        entry.cmd === "get_item_by_barcode" &&
        entry.args?.barcode === "6221000000011",
    );
    check(
      "POS looked the scanned barcode up in the backend",
      barcodeLookups.length >= 3,
      String(barcodeLookups.length),
    );

    const sale = invokes.find((entry) => entry.cmd === "create_sale_invoice");
    const salePayload = sale?.args?.payload;
    check(
      "sale payload contains the scanned lines, customer and notes",
      Boolean(
        salePayload &&
          salePayload.items.length === 3 &&
          salePayload.items[0]?.itemId === 1 &&
          salePayload.items[0]?.qty === 2 &&
          salePayload.customerId === 1 &&
          salePayload.notes === "ملاحظة اختبار",
      ),
      JSON.stringify(salePayload ?? null),
    );

    const fatal = pageErrors.filter((message) =>
      /is not a function|is not defined|before initialization|more hooks/i.test(
        message,
      ),
    );
    check("no fatal page errors", fatal.length === 0, fatal.join(" | "));
  } finally {
    if (browser) await browser.close();
    preview.kill("SIGTERM");
  }

  if (failures.length > 0) {
    console.error(`\n✗ ${failures.length} smoke check(s) failed.`);
    process.exit(1);
  }
  console.log("\n✓ Smoke test passed: create → scan → quick-add → sale.");
}

main().catch((error) => {
  console.error("smoke test error:", error);
  process.exit(2);
});
