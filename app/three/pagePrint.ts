/**
 * Prints the visible page onto a canvas: text, hairlines and small icons, at the
 * exact positions the browser laid them out. It only has to match what this site
 * is made of, which is type and rules, so it is far smaller than a DOM renderer.
 */
export function printPage(
  root: HTMLElement,
  width: number,
  height: number,
  dpr: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(dpr, dpr);
  ctx.textBaseline = "alphabetic";

  const range = document.createRange();
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      const box = node.getBoundingClientRect();
      if (box.top > height || box.bottom < 0 || !box.width) continue;
      const css = getComputedStyle(node);
      if (css.visibility === "hidden") continue;
      if (parseFloat(css.borderLeftWidth)) {
        ctx.fillStyle = css.borderLeftColor;
        ctx.fillRect(box.left, box.top, 1, box.height);
      }
      if (parseFloat(css.borderBottomWidth)) {
        ctx.fillStyle = css.borderBottomColor;
        ctx.fillRect(box.left, box.bottom - 1, box.width, 1);
      }
      continue;
    }

    const parent = node.parentElement;
    const text = node.textContent ?? "";
    if (!parent || !text.trim()) continue;
    // Nuxt's route announcer: read aloud, never seen.
    if (parent.closest("[aria-live]")) continue;
    range.selectNodeContents(node);
    const bounds = range.getBoundingClientRect();
    if (bounds.top > height || bounds.bottom < 0) continue;

    const css = getComputedStyle(parent);
    if (css.visibility === "hidden") continue;
    ctx.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    ctx.letterSpacing =
      css.letterSpacing === "normal" ? "0px" : css.letterSpacing;
    ctx.fillStyle = css.color;
    const metrics = ctx.measureText("x");
    const ascent = metrics.fontBoundingBoxAscent;
    const content = ascent + metrics.fontBoundingBoxDescent;

    // Word by word: that finds the browser's own line breaks without guessing.
    for (const word of text.matchAll(/\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const box = range.getBoundingClientRect();
      const shown =
        css.textTransform === "uppercase" ? word[0].toUpperCase() : word[0];
      ctx.fillText(
        shown,
        box.left,
        box.top + (box.height - content) / 2 + ascent,
      );
    }
  }
  return canvas;
}
