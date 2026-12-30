// A position that is not a plain number (a [x, y] pair from cell(), undefined, NaN) used to draw text off the top of the picture with no hint
// why. The pieces check their positions first, so the scene writer is told exactly what was wrong.
export function needNumbers(piece: string, values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`${piece}: ${name} must be a plain number of pixels, but it is ${JSON.stringify(value) ?? "undefined"}. cell(col, row) returns a pair [x, y]: use cell(col, row)[0] for x and cell(col, row)[1] for y.`);
    }
  }
}