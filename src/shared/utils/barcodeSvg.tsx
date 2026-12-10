import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import Barcode from "react-barcode";

/**
 * Renders a barcode as standalone SVG markup for embedding in print HTML.
 * Printing previously pointed <img> tags at barcode.tec-it.com, which broke
 * offline and added a network round-trip to every label.
 *
 * React's server renderer would pull a large extra chunk into the desktop
 * bundle, so render into a detached node and read its markup instead.
 */
export function barcodeSvgMarkup(
  value: string,
  options: { width?: number; height?: number } = {},
): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }

  const container = document.createElement("div");
  const root = createRoot(container);

  flushSync(() => {
    root.render(
      <Barcode
        value={trimmed}
        format="CODE128"
        width={options.width ?? 1.2}
        height={options.height ?? 42}
        displayValue={false}
        margin={0}
      />,
    );
  });

  const markup = container.innerHTML;
  root.unmount();

  return markup;
}
