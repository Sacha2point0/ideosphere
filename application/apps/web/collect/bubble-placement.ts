type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

// Coordinates are relative to the viewport. Prefer the visible stage, then use
// the extra space above or below it before shortening a long, scrollable quote.
export function bubblePlacement(
  anchor: Bounds,
  stage: Bounds,
  screen: { width: number; height: number },
  width: number,
  height: number,
  touch: boolean,
) {
  const small = screen.width <= 700;
  const pad = small ? 14 : Math.max(19, screen.width * 0.023);
  const gap = small ? 17 : clamp(screen.width * 0.017, 21, 36);
  const top = Math.max(stage.top, anchor.top),
    bottom = Math.min(stage.bottom, anchor.bottom);
  const cx = (anchor.left + anchor.right) / 2,
    cy = (top + bottom) / 2;
  const left = anchor.left - pad - gap,
    right = screen.width - pad - anchor.right - gap;
  let minY = Math.max(10, stage.top + 2),
    maxY = Math.min(screen.height - 12, stage.bottom - 8);
  const verticalSpace = () => Math.max(top - minY, maxY - bottom) - gap;
  if (verticalSpace() < height && (Math.max(left, right) < width || maxY - minY < height)) {
    minY = 10;
    maxY = screen.height - 12;
  }
  if (verticalSpace() < height && Math.max(left, right) >= width) {
    const h = Math.min(height, maxY - minY);
    const y = clamp(cy - h / 2, minY, maxY - h);
    const pin = clamp(cy - y, 25, h - 25);
    const before = left >= right;
    return {
      side: before ? "left" : "right",
      x: before ? anchor.left - gap - width : anchor.right + gap,
      y,
      pin,
      origin: (before ? "100% " : "0% ") + pin + "px",
      height: h,
      gap,
    };
  }
  const up = (touch && top - minY - gap >= height) || top - minY > maxY - bottom;
  const x = clamp(cx - width / 2, pad, screen.width - pad - width);
  const h = Math.min(height, Math.max(124, verticalSpace()));
  const y = clamp(up ? top - gap - h : bottom + gap, minY, maxY - h);
  const pin = clamp(cx - x, 28, width - 28);
  return {
    side: up ? "top" : "bottom",
    x,
    y,
    pin,
    origin: pin + "px " + (up ? "100%" : "0%"),
    height: h,
    gap,
  };
}

export function positionBubble(tip: HTMLElement, stage: HTMLElement) {
  const target = document.getElementById("pop-" + tip.dataset.anchor);
  if (!target) return;
  const anchor = target.classList.contains("expanded") ? (target.firstElementChild ?? target) : target;
  tip.style.removeProperty("--available");
  const place = bubblePlacement(
    anchor.getBoundingClientRect(),
    stage.getBoundingClientRect(),
    { width: innerWidth, height: innerHeight },
    tip.offsetWidth,
    tip.offsetHeight,
    tip.dataset.touch === "true",
  );
  tip.dataset.side = place.side;
  tip.style.left = Math.round(place.x) + "px";
  tip.style.top = Math.round(place.y) + "px";
  tip.style.transformOrigin = place.origin;
  tip.style.setProperty("--pin", Math.round(place.pin) + "px");
  tip.style.setProperty("--available", Math.floor(place.height) + "px");
  tip.style.setProperty("--gap", place.gap + "px");
}
