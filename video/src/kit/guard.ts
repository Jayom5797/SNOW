// A position that is not a plain number (a [x, y] pair from cell(), undefined, NaN) used to draw text off the top of the picture with no hint
// why. The pieces check their positions first, so the scene writer is told exactly what was wrong.
export function needNumbers(piece: string, values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${piece}: ${name} must be a plain number of pixels, but it is ${JSON.stringify(value) ?? "undefined"}. cell(col, row) returns a pair [x, y]: use cell(col, row)[0] for x and cell(col, row)[1] for y.`);
    }
  }
}

/** Text lives on the 1920 x 1080 stage. A position outside it is almost always a number meant for somewhere else (a position inside a window, a size, a fraction). */
export function onStage(piece: string, x: number, y: number): void {
  if (x < 0 || x > 1920 || y < 0 || y > 1080) {
    throw new Error(`${piece}: x ${Math.round(x)}, y ${Math.round(y)} is outside the 1920 x 1080 stage. x and y are STAGE pixels (x 60 to 1860, y 60 to 1020), even for a piece placed inside a Device or over another piece.`);
  }
}