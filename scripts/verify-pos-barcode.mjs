// Temporary end-to-end check for the POS barcode + shortcut work.
// Serves the production bundle, stubs Tauri IPC, and drives the real UI.

import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4188;
const BASE = `http://127.0.0.1:${PORT}`;

// Pick any installed headless shell so the script works across Playwright
// versions (the reports verifier hardcodes one and breaks after an update).
function resolveHeadlessShell() {
  if (process.env.CHROMIUM_EXECUTABLE) {
    return process.env.CHROMIUM_EXECUTABLE;
  }

  const cacheRoot = path.join(
    process.env.HOME ?? "",
    ".cache/ms-playwright",
  );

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

      if (existsSync(executable)) {
        return executable;
      }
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

const item = (overrides = {}) => ({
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
  ...overrides,
});

const ITEMS = [
  item(),
  item({
    id: 2,
    barcode: "6221000000028",
    name_ar: "صنف ثانٍ",
    sell_price_millieme: 12500,
  }),
];

const TAURI_STUB = `
  window.__INVOKES__ = [];
  window.__TAURI_INTERNALS__ = {
    transformCallback: (cb) => cb,
    invoke: (cmd, args) => {
      window.__INVOKES__.push({ cmd, args });
      const items = ${JSON.stringify(ITEMS)};
      switch (cmd) {
        case "get_current_user":
          return Promise.resolve({ id: 1, name: "Verify", username: "admin", role: "admin", is_active: 1, created_at: "2024-01-01" });
        case "is_first_launch":
          return Promise.resolve(false);
        case "get_active_session":
          return Promise.resolve({ id: 7, cashier_id: 1, opened_at: "2026-01-01T09:00:00Z", closed_at: null, opening_cash_millieme: 0, closing_cash_millieme: 0, status: "open", notes: null });
        case "list_categories":
          return Promise.resolve([{ id: 1, name_ar: "عام", created_at: "2026-01-01T00:00:00Z" }]);
        case "search_items":
        case "list_items":
          return Promise.resolve(items);
        case "list_customers":
          return Promise.resolve([]);
        case "get_settings":
          return Promise.resolve({});
        case "get_item_by_barcode": {
          const found = items.find((entry) => entry.barcode === args.barcode);
          if (found) return Promise.resolve(found);
          return Promise.reject({ code: "NOT_FOUND", message_ar: "الصنف غير موجود", message_en: "Item not found" });
        }
        case "create_item": {
          const payload = args.payload || {};
          return Promise.resolve({ ...items[0], id: 99, barcode: payload.barcode, name_ar: payload.name_ar, sell_price_millieme: payload.sell_price_millieme, buy_price_millieme: payload.buy_price_millieme, current_stock: 0 });
        }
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
      viewport: { width: 1400, height: 950 },
    });
    await context.addInitScript(TAURI_STUB);

    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto(`${BASE}/pos`, { waitUntil: "networkidle" });
    const searchInput = page.getByPlaceholder("ابحث بالاسم أو الباركود");
    await searchInput.waitFor({ state: "visible", timeout: 10000 });

    // --- 1. Enter-suffix scan adds straight to the cart -------------------
    await searchInput.focus();
    await page.keyboard.type("6221000000011", { delay: 2 });
    await page.keyboard.press("Enter");
    const cartTable = page.locator("table").last();
    const firstRow = cartTable
      .locator("tbody tr", { hasText: "صنف تجريبي" })
      .first();
    await firstRow.waitFor({ state: "visible", timeout: 5000 });
    check("Enter-suffix scan adds the item to the cart", true);
    check(
      "search cleared after scan",
      (await searchInput.inputValue()) === "",
      await searchInput.inputValue(),
    );

    // --- 2. Scanning the same barcode again increments the quantity ------
    await page.keyboard.type("6221000000011", { delay: 2 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const qtyInput = firstRow.locator('input[type="number"]').first();
    check(
      "second scan increments quantity",
      (await qtyInput.inputValue()) === "2",
      await qtyInput.inputValue(),
    );

    // --- 3. Scanner without Enter (idle commit) --------------------------
    await page.keyboard.type("6221000000028", { delay: 2 });
    await page.waitForTimeout(600);
    const secondRow = cartTable
      .locator("tbody tr", { hasText: "صنف ثانٍ" })
      .first();
    check(
      "idle commit adds a scan without Enter",
      (await secondRow.count()) > 0,
    );
    check(
      "search cleared after idle scan",
      (await searchInput.inputValue()) === "",
      await searchInput.inputValue(),
    );

    // --- 4. Enter on a qty input returns focus to search -----------------
    await qtyInput.focus();
    await page.keyboard.press("Enter");
    const activeIsSearch = await page.evaluate(
      () => document.activeElement?.getAttribute("placeholder") === "ابحث بالاسم أو الباركود",
    );
    check("Enter in qty input refocuses search", activeIsSearch);

    // --- 5. F1 opens the shortcuts dialog --------------------------------
    await page.keyboard.press("F1");
    await page.getByText("اختصارات لوحة المفاتيح").first().waitFor({ timeout: 3000 });
    check("F1 opens the shortcuts help", true);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    // --- 6. Unknown barcode offers quick add and auto-adds the item ------
    await searchInput.focus();
    await page.keyboard.type("9998887776665", { delay: 2 });
    await page.keyboard.press("Enter");
    const addItemAction = page.getByRole("button", { name: "إضافة صنف" });
    await addItemAction.waitFor({ state: "visible", timeout: 5000 });
    check("unknown barcode shows the quick-add action", true);

    await addItemAction.click();
    const barcodeField = page.locator('input[dir="ltr"]').first();
    await barcodeField.waitFor({ state: "visible", timeout: 5000 });
    check(
      "quick-add dialog prefills the scanned barcode",
      (await barcodeField.inputValue()) === "9998887776665",
      await barcodeField.inputValue(),
    );

    await page.getByLabel("اسم الصنف *").fill("منتج جديد");
    await page.getByLabel("سعر الشراء *").fill("4");
    await page.getByLabel("سعر البيع *").fill("6");
    await page.getByRole("button", { name: "إضافة الصنف" }).click();

    const newRow = cartTable
      .locator("tbody tr", { hasText: "منتج جديد" })
      .first();
    await newRow.waitFor({ state: "visible", timeout: 5000 });
    check("quick-add adds the created item to the cart", true);

    // --- 7. F2 focuses search --------------------------------------------
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("F2");
    const f2Focused = await page.evaluate(
      () => document.activeElement?.getAttribute("placeholder") === "ابحث بالاسم أو الباركود",
    );
    check("F2 focuses the search input", f2Focused);

    // --- 7b. F3 focuses the customer picker ------------------------------
    await page.keyboard.press("F3");
    const f3Focused = await page.evaluate(
      () =>
        document.activeElement?.getAttribute("placeholder") ===
        "اختر عميل (اختياري)",
    );
    check("F3 focuses the customer input", f3Focused);

    // --- 7c. F7 asks before clearing, then F9 refuses an empty cart -----
    // window.confirm cannot be used here: the Tauri webview auto-accepts it,
    // so the guard is an in-app dialog and must be visible before the clear.
    const rowsBeforeF7 = await cartTable.locator("tbody tr").count();
    await page.keyboard.press("F7");
    await page
      .getByText("مسح الفاتورة الحالية؟")
      .waitFor({ state: "visible", timeout: 3000 });
    const rowsWhileConfirming = await cartTable.locator("tbody tr").count();
    check(
      "F7 asks before clearing the invoice",
      rowsBeforeF7 > 0 && rowsWhileConfirming === rowsBeforeF7,
      `${rowsBeforeF7} -> ${rowsWhileConfirming}`,
    );

    await page
      .getByRole("button", { name: "مسح الفاتورة", exact: true })
      .click();
    await page.waitForTimeout(400);
    // The cart table is replaced by an empty state, so count the cart rows
    // before it disappears rather than reading the catalog table after it does.
    await page
      .getByText("لا توجد أصناف — ابدأ بإضافة أصناف")
      .waitFor({ state: "visible", timeout: 3000 });
    const activePlaceholder = await page.evaluate(
      () => document.activeElement?.getAttribute("placeholder") ?? null,
    );
    check(
      "F7 clears the invoice and refocuses search",
      activePlaceholder === "ابحث بالاسم أو الباركود",
      `focus=${activePlaceholder}`,
    );
    await page.keyboard.press("F9");
    await page
      .getByText("أضف أصنافًا أولًا قبل إتمام البيع")
      .first()
      .waitFor({ state: "visible", timeout: 3000 });
    check("F9 refuses to submit an empty cart", true);

    // --- 8. Label printing renders a local SVG, not a remote image ------
    await page.goto(`${BASE}/items`, { waitUntil: "networkidle" });
    const printButton = page
      .getByRole("button", { name: "طباعة باركود" })
      .first();
    await printButton.waitFor({ state: "visible", timeout: 10000 });
    await printButton.click();
    await page
      .getByRole("button", { name: /طباعة 1 ملصق/ })
      .click();

    const labelMarkup = await page.evaluate(async () => {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const frames = Array.from(document.querySelectorAll("iframe"));
        for (const frame of frames) {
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
      "label printing uses local SVG instead of a remote barcode image",
      labelMarkup?.svg === true && labelMarkup?.remote === false,
      JSON.stringify(labelMarkup),
    );

    // --- 9. New-item dialog arms the barcode field for a scan ------------
    await page.getByRole("button", { name: "إضافة صنف جديد" }).first().click();
    await page.waitForTimeout(300);
    const barcodeFocused = await page.evaluate(() => {
      const element = document.activeElement;
      return (
        element?.tagName === "INPUT" &&
        element.getAttribute("dir") === "ltr"
      );
    });
    check("new-item dialog focuses the barcode field", barcodeFocused);

    // A narrow grid cell once clipped the input down to a few pixels: the
    // scanned code was stored but invisible to the cashier.
    const barcodeBox = await page
      .locator('input[dir="ltr"]')
      .first()
      .boundingBox();
    const barcodeWidth = Math.round(barcodeBox?.width ?? 0);
    check(
      "barcode field is wide enough to read a scanned code",
      barcodeWidth >= 200,
      `${barcodeWidth}px`,
    );

    await page.getByRole("button", { name: "توليد" }).click();
    await page.waitForTimeout(400);
    const generatedBarcode = await page
      .locator('input[dir="ltr"]')
      .first()
      .inputValue();
    check(
      "generate button fills a 13-digit internal barcode",
      /^2\d{12}$/.test(generatedBarcode),
      generatedBarcode,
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
    console.error(`\n✗ ${failures.length} check(s) failed.`);
    process.exit(1);
  }
  console.log("\n✓ POS barcode/shortcut checks passed.");
}

main().catch((error) => {
  console.error("verify script error:", error);
  process.exit(2);
});
