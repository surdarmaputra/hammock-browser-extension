// Screenshot lightbox: click or tap a screenshot to open it full screen, then
// pinch, wheel, double-tap or use the buttons to zoom and drag to pan.
(() => {
  const shots = [...document.querySelectorAll("img.shot")];
  if (shots.length === 0) return;

  const MAX_SCALE = 5;
  const DOUBLE_TAP_SCALE = 2.5;
  const TAP_MS = 300;
  const TAP_SLOP = 8;

  let root;
  let stage;
  let img;
  let caption;
  let counter;
  let opener;
  let index = 0;
  let fitW = 0;
  let fitH = 0;
  let scale = 1;
  let x = 0;
  let y = 0;
  let lastTap = { time: 0, x: 0, y: 0 };
  const pointers = new Map();
  let gesture = null;

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  const button = (label, text, className) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `lb-btn ${className ?? ""}`.trim();
    b.setAttribute("aria-label", label);
    b.textContent = text;
    return b;
  };

  const build = () => {
    root = document.createElement("div");
    root.className = "lightbox";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Screenshot viewer");
    root.hidden = true;

    stage = document.createElement("div");
    stage.className = "lb-stage";
    img = document.createElement("img");
    img.className = "lb-img";
    img.draggable = false;
    img.alt = "";
    stage.append(img);

    const bar = document.createElement("div");
    bar.className = "lb-bar";
    const zoomOut = button("Zoom out", "−");
    const zoomIn = button("Zoom in", "+");
    const reset = button("Reset zoom", "Fit", "lb-text");
    const prev = button("Previous screenshot", "‹", "lb-prev");
    const next = button("Next screenshot", "›", "lb-next");
    const close = button("Close", "×", "lb-close");
    counter = document.createElement("span");
    counter.className = "lb-counter";
    bar.append(zoomOut, reset, zoomIn);

    caption = document.createElement("p");
    caption.className = "lb-caption";

    root.append(stage, bar, prev, next, close, caption, counter);
    document.body.append(root);

    zoomIn.addEventListener("click", () => zoomAt(vw() / 2, vh() / 2, 1.6));
    zoomOut.addEventListener("click", () => zoomAt(vw() / 2, vh() / 2, 1 / 1.6));
    reset.addEventListener("click", () => setView(1, 0, 0));
    prev.addEventListener("click", () => show(index - 1));
    next.addEventListener("click", () => show(index + 1));
    close.addEventListener("click", closeBox);

    stage.addEventListener("pointerdown", onPointerDown);
    stage.addEventListener("pointermove", onPointerMove);
    stage.addEventListener("pointerup", onPointerUp);
    stage.addEventListener("pointercancel", onPointerUp);
    stage.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", () => {
      if (!root.hidden) layout();
    });
  };

  const vw = () => stage.clientWidth;
  const vh = () => stage.clientHeight;

  const applyTransform = () => {
    img.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };

  // Keep the image covering the viewport when zoomed, centred when smaller.
  const constrain = () => {
    const w = fitW * scale;
    const h = fitH * scale;
    x = w <= vw() ? (vw() - w) / 2 : clamp(x, vw() - w, 0);
    y = h <= vh() ? (vh() - h) / 2 : clamp(y, vh() - h, 0);
  };

  const setView = (s, nx, ny) => {
    scale = s;
    x = nx;
    y = ny;
    constrain();
    applyTransform();
    root.classList.toggle("zoomed", scale > 1.001);
  };

  const zoomAt = (cx, cy, factor) => {
    const next = clamp(scale * factor, 1, MAX_SCALE);
    const ratio = next / scale;
    setView(next, cx - (cx - x) * ratio, cy - (cy - y) * ratio);
  };

  const layout = () => {
    const ratio = img.naturalWidth / img.naturalHeight || 1.6;
    const maxW = vw() - 24;
    const maxH = vh() - 24;
    fitW = Math.min(maxW, maxH * ratio);
    fitH = fitW / ratio;
    img.style.width = `${fitW}px`;
    img.style.height = `${fitH}px`;
    setView(1, 0, 0);
  };

  const show = (i) => {
    index = (i + shots.length) % shots.length;
    const shot = shots[index];
    img.src = shot.currentSrc || shot.src;
    img.alt = shot.alt;
    const fig = shot.closest("figure")?.querySelector("figcaption");
    caption.textContent = fig?.textContent ?? shot.alt;
    counter.textContent = `${index + 1} / ${shots.length}`;
    pointers.clear();
    gesture = null;
    if (img.complete && img.naturalWidth) layout();
    else {
      // Size from the thumbnail's aspect ratio until the file reports its own.
      img.onload = layout;
      layout();
    }
  };

  const open = (i, from) => {
    if (!root) build();
    opener = from;
    root.hidden = false;
    document.documentElement.classList.add("lb-open");
    show(i);
    requestAnimationFrame(() => root.classList.add("open"));
    root.querySelector(".lb-close").focus();
  };

  const closeBox = () => {
    root.classList.remove("open", "zoomed");
    root.hidden = true;
    document.documentElement.classList.remove("lb-open");
    opener?.focus();
  };

  const toggleZoom = (cx, cy) => {
    if (scale > 1.001) setView(1, 0, 0);
    else zoomAt(cx, cy, DOUBLE_TAP_SCALE);
  };

  const local = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e) => {
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // Capture is best effort; panning still works inside the stage.
    }
    pointers.set(e.pointerId, local(e));
    const pts = [...pointers.values()];
    gesture = {
      startX: pts[0].x,
      startY: pts[0].y,
      startTime: e.timeStamp,
      moved: pts.length >= 2,
      onImage: e.target === img,
      pinch: pts.length === 2 ? pinchState(pts) : null,
    };
  };

  const pinchState = ([a, b]) => ({
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    cx: (a.x + b.x) / 2,
    cy: (a.y + b.y) / 2,
  });

  const onPointerMove = (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const prev = pointers.get(e.pointerId);
    const cur = local(e);
    pointers.set(e.pointerId, cur);
    if (Math.hypot(cur.x - gesture.startX, cur.y - gesture.startY) > TAP_SLOP) {
      gesture.moved = true;
    }
    const pts = [...pointers.values()];
    if (pts.length >= 2) {
      const next = pinchState(pts);
      const before = gesture.pinch ?? next;
      const s = clamp(scale * (next.dist / before.dist), 1, MAX_SCALE);
      const ratio = s / scale;
      // Zoom about the previous midpoint, then follow the midpoint's drift.
      setView(
        s,
        next.cx - (before.cx - x) * ratio,
        next.cy - (before.cy - y) * ratio,
      );
      gesture.pinch = next;
      gesture.moved = true;
    } else if (scale > 1.001) {
      setView(scale, x + cur.x - prev.x, y + cur.y - prev.y);
    }
  };

  const onPointerUp = (e) => {
    const g = gesture;
    pointers.delete(e.pointerId);
    if (pointers.size > 0) {
      // Two fingers down to one: continue panning without a jump.
      if (g) g.pinch = null;
      return;
    }
    gesture = null;
    if (!g || g.moved || e.type === "pointercancel") return;
    if (e.timeStamp - g.startTime > TAP_MS) return;

    const p = local(e);
    const isDouble =
      e.timeStamp - lastTap.time < TAP_MS &&
      Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30;
    if (isDouble) {
      lastTap = { time: 0, x: 0, y: 0 };
      toggleZoom(p.x, p.y);
      return;
    }
    lastTap = { time: e.timeStamp, x: p.x, y: p.y };
    // A single tap on the dark backdrop closes; taps on the image do not.
    if (!g.onImage) {
      const t = e.timeStamp;
      setTimeout(() => {
        if (lastTap.time === t && !root.hidden) closeBox();
      }, TAP_MS);
    }
  };

  const onWheel = (e) => {
    e.preventDefault();
    const p = local(e);
    // Trackpad pinch arrives as ctrl+wheel with small deltas.
    const k = e.ctrlKey ? 0.01 : 0.0018;
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * k));
  };

  const onKeyDown = (e) => {
    switch (e.key) {
      case "Escape":
        closeBox();
        break;
      case "ArrowLeft":
        show(index - 1);
        break;
      case "ArrowRight":
        show(index + 1);
        break;
      case "+":
      case "=":
        zoomAt(vw() / 2, vh() / 2, 1.4);
        break;
      case "-":
        zoomAt(vw() / 2, vh() / 2, 1 / 1.4);
        break;
      case "0":
        setView(1, 0, 0);
        break;
      case "Tab": {
        // Keep focus inside the dialog.
        const items = [...root.querySelectorAll("button")];
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      default:
        return;
    }
    e.preventDefault();
  };

  shots.forEach((shot, i) => {
    shot.tabIndex = 0;
    shot.setAttribute("role", "button");
    shot.setAttribute("aria-label", `Zoom screenshot: ${shot.alt}`);
    shot.addEventListener("click", () => open(i, shot));
    shot.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open(i, shot);
      }
    });
  });
})();
