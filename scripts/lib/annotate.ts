// Draws hand-annotated callouts (highlight boxes, curved arrows, handwritten
// notes, numbered badges) over a live Playwright page, so a screenshot of the
// real UI can explain itself. Targets are Locators, resolved to boxes on the
// page, so annotations follow the UI instead of hard-coded coordinates.
import type { Locator, Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FONT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../branding/src/fonts/Caveat.ttf",
);

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Target = Locator | Rect;
export type Side = "left" | "right" | "top" | "bottom";

export type Annotation =
  | {
      /** Hand-drawn rounded outline around an element. */
      kind: "box";
      target: Target;
      pad?: number;
    }
  | {
      /** Handwritten note at `at` (top-left of the text), with an optional curved arrow to a target side. */
      kind: "note";
      text: string;
      at: { x: number; y: number };
      to?: Target;
      /** Side of the target the arrow lands on. Default: the side facing the note. */
      side?: Side;
      /** Curvature, as a fraction of the arrow length. Negative bends the other way. */
      bend?: number;
      size?: number;
      tilt?: number;
    }
  | {
      /** Numbered circle on a corner of an element. */
      kind: "badge";
      n: number;
      target: Target;
      corner?: "tl" | "tr" | "bl" | "br";
    };

type Resolved =
  | { kind: "box"; rect: Rect; pad: number }
  | {
      kind: "note";
      text: string;
      at: { x: number; y: number };
      to: Rect | null;
      side: Side | null;
      bend: number;
      size: number;
      tilt: number;
    }
  | { kind: "badge"; n: number; rect: Rect; corner: "tl" | "tr" | "bl" | "br" };

async function resolveRect(target: Target): Promise<Rect> {
  if (!("boundingBox" in target)) return target;
  const box = await target.first().boundingBox();
  if (box === null) throw new Error("annotation target is not visible");
  return box;
}

async function resolve(items: Annotation[]): Promise<Resolved[]> {
  const out: Resolved[] = [];
  for (const item of items) {
    if (item.kind === "box") {
      out.push({
        kind: "box",
        rect: await resolveRect(item.target),
        pad: item.pad ?? 6,
      });
    } else if (item.kind === "badge") {
      out.push({
        kind: "badge",
        n: item.n,
        rect: await resolveRect(item.target),
        corner: item.corner ?? "tl",
      });
    } else {
      out.push({
        kind: "note",
        text: item.text,
        at: item.at,
        to: item.to === undefined ? null : await resolveRect(item.to),
        side: item.side ?? null,
        bend: item.bend ?? 0.25,
        size: item.size ?? 28,
        tilt: item.tilt ?? -2,
      });
    }
  }
  return out;
}

const INK = "#e8590c";

/** Runs in the page: registers the handwriting font and waits until it is usable. */
async function loadFont(font: string): Promise<void> {
  if (document.getElementById("hammock-annotations-font") === null) {
    const style = document.createElement("style");
    style.id = "hammock-annotations-font";
    style.textContent = `@font-face{font-family:"Caveat";font-weight:400 700;src:url(data:font/ttf;base64,${font}) format("truetype")}`;
    document.head.append(style);
  }
  await document.fonts.load('600 28px "Caveat"');
}

/** Runs in the page: builds one fixed SVG layer over the whole viewport. */
function draw(args: { items: Resolved[]; ink: string }): void {
  const { items, ink } = args;
  const NS = "http://www.w3.org/2000/svg";
  document.getElementById("hammock-annotations")?.remove();

  const el = (name: string, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, String(value));
    }
    return node;
  };

  const svg = el("svg", {
    id: "hammock-annotations",
    width: window.innerWidth,
    height: window.innerHeight,
  });
  Object.assign(svg.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483647",
    pointerEvents: "none",
  });

  const defs = el("defs", {});
  const filter = el("filter", {
    id: "rough",
    x: "-5%",
    y: "-5%",
    width: "110%",
    height: "110%",
  });
  filter.append(
    el("feTurbulence", {
      type: "fractalNoise",
      baseFrequency: 0.035,
      numOctaves: 2,
      seed: 7,
      result: "noise",
    }),
    el("feDisplacementMap", { in: "SourceGraphic", in2: "noise", scale: 3.2 }),
  );
  defs.append(filter);
  svg.append(defs);
  // Attached first: text can only be measured once it is rendered. It sits
  // on <html>, outside <body>, so a zoomed <body> does not scale it.
  document.documentElement.append(svg);

  const strokes = el("g", {
    filter: "url(#rough)",
    fill: "none",
    stroke: ink,
    "stroke-width": 3.2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  const labels = el("g", {});
  svg.append(strokes, labels);

  for (const item of items) {
    if (item.kind === "box") {
      const { rect, pad } = item;
      strokes.append(
        el("rect", {
          x: rect.x - pad,
          y: rect.y - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
          rx: 9,
          fill: ink,
          "fill-opacity": 0.07,
        }),
        // A second, offset pass reads as a pen going over the shape twice.
        el("rect", {
          x: rect.x - pad - 1.5,
          y: rect.y - pad + 1,
          width: rect.width + pad * 2 + 2,
          height: rect.height + pad * 2 + 1,
          rx: 11,
          "stroke-width": 1.6,
        }),
      );
    } else if (item.kind === "badge") {
      const { rect, corner } = item;
      const cx = corner.endsWith("l") ? rect.x - 6 : rect.x + rect.width + 6;
      const cy = corner.startsWith("t") ? rect.y - 6 : rect.y + rect.height + 6;
      labels.append(
        el("circle", {
          cx,
          cy,
          r: 14,
          fill: ink,
          stroke: "#fff",
          "stroke-width": 2,
        }),
      );
      const digit = el("text", {
        x: cx,
        y: cy + 7,
        "text-anchor": "middle",
        "font-family": "Caveat, cursive",
        "font-size": 22,
        "font-weight": 700,
        fill: "#fff",
      });
      digit.textContent = String(item.n);
      labels.append(digit);
    } else {
      const text = el("text", {
        "font-family": "Caveat, cursive",
        "font-size": item.size,
        "font-weight": 600,
        fill: ink,
        stroke: "#fff",
        "stroke-width": 6,
        "stroke-linejoin": "round",
        "paint-order": "stroke",
      }) as SVGTextElement;
      item.text.split("\n").forEach((line, index) => {
        const span = el("tspan", {
          x: item.at.x,
          y: item.at.y + item.size * (0.85 + index * 1.05),
        });
        span.textContent = line;
        text.append(span);
      });
      const group = el("g", {});
      group.append(text);
      labels.append(group);
      const box = text.getBBox();
      group.setAttribute(
        "transform",
        `rotate(${item.tilt} ${box.x} ${box.y + box.height})`,
      );

      if (item.to === null) continue;
      const to = item.to;
      const center = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
      const noteCenter = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      };
      const side: Side =
        item.side ??
        (Math.abs(noteCenter.x - center.x) / (to.width + box.width) >
        Math.abs(noteCenter.y - center.y) / (to.height + box.height)
          ? noteCenter.x < center.x
            ? "left"
            : "right"
          : noteCenter.y < center.y
            ? "top"
            : "bottom");
      const gap = 8;
      const end =
        side === "left"
          ? { x: to.x - gap, y: center.y }
          : side === "right"
            ? { x: to.x + to.width + gap, y: center.y }
            : side === "top"
              ? { x: center.x, y: to.y - gap }
              : { x: center.x, y: to.y + to.height + gap };

      const dx = end.x - noteCenter.x;
      const dy = end.y - noteCenter.y;
      const horizontal =
        Math.abs(dx) / (box.width / 2 + 1) >
        Math.abs(dy) / (box.height / 2 + 1);
      const start = horizontal
        ? {
            x: dx > 0 ? box.x + box.width + 8 : box.x - 8,
            y: noteCenter.y,
          }
        : {
            x: noteCenter.x,
            y: dy > 0 ? box.y + box.height + 6 : box.y - 6,
          };

      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const control = {
        x:
          (start.x + end.x) / 2 -
          ((end.y - start.y) / length) * length * item.bend,
        y:
          (start.y + end.y) / 2 +
          ((end.x - start.x) / length) * length * item.bend,
      };
      strokes.append(
        el("path", {
          d: `M${start.x} ${start.y} Q${control.x} ${control.y} ${end.x} ${end.y}`,
        }),
      );
      const heading = Math.atan2(end.y - control.y, end.x - control.x);
      const head = (offset: number) =>
        `${end.x - Math.cos(heading + offset) * 15} ${end.y - Math.sin(heading + offset) * 15}`;
      strokes.append(
        el("path", {
          d: `M${head(0.45)} L${end.x} ${end.y} L${head(-0.45)}`,
        }),
      );
    }
  }
}

export async function annotate(page: Page, items: Annotation[]): Promise<void> {
  const font = (await readFile(FONT_PATH)).toString("base64");
  // tsx compiles with keepNames, which wraps functions in an `__name` helper
  // that does not exist inside the page.
  await page.evaluate("globalThis.__name ??= (fn) => fn");
  await page.evaluate(loadFont, font);
  await page.evaluate(draw, { items: await resolve(items), ink: INK });
}

export async function clearAnnotations(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.getElementById("hammock-annotations")?.remove();
    document.getElementById("hammock-annotations-font")?.remove();
  });
}
