const PIECES = 90;
const SECONDS = 2.6;

/** Two fountains, from the bottom corners toward the middle. */
export function celebrate(): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = document.createElement("canvas");
  canvas.id = "confetti";
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  document.body.append(canvas);
  const pen = canvas.getContext("2d")!;
  const colors = ["#FFFFFF", "#C3CCE8", "#F2C14E", "#E5533D", "#6A4FA3"];
  const unit = innerHeight / 8;
  const pieces = Array.from({ length: PIECES }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: side < 0 ? 0 : innerWidth, y: innerHeight, color: colors[i % colors.length],
      dx: (-side * (1 + 5.5 * Math.random()) * innerWidth) / 14, dy: -(6 + 5 * Math.random()) * unit,
      angle: 0, spin: (Math.random() - 0.5) * 18,
    };
  });
  const start = performance.now();
  let last = start;
  const draw = (now: number) => {
    const age = (now - start) / 1000;
    const step = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (age > SECONDS) return canvas.remove();
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.globalAlpha = Math.min(1, (SECONDS - age) / 0.7);
    for (const piece of pieces) {
      piece.dy += 7.5 * unit * step;
      piece.dx *= 1 - 0.5 * step;
      piece.dy *= 1 - 0.5 * step;
      piece.x += piece.dx * step;
      piece.y += piece.dy * step;
      piece.angle += piece.spin * step;
      pen.setTransform(Math.cos(piece.angle), Math.sin(piece.angle), -Math.sin(piece.angle), Math.cos(piece.angle), piece.x, piece.y);
      pen.fillStyle = piece.color;
      pen.fillRect(-4, -7, 8, 14);
    }
    pen.resetTransform();
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
