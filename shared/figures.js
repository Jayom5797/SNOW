// The figures a repository states about itself: accuracy, scores, error rates, sizes. Found by reading its documents, so the outline can be
// written from what is really there (and so a repository that states figures does not get an outline with no figures scene).
//
// A line counts when it holds a percentage (96.75%) or a decimal next to a word that names a measure (accuracy, F1, AUC, ECE, precision,
// recall, loss, latency, ...). A figure inside a name (ResNet50, COVID-19) is not a figure. Pure text in, plain objects out.

const MEASURE = /\b(accuracy|acc|f1|auc|roc|ece|precision|recall|loss|error|score|latency|throughput|speed|rmse|mae|map|bleu|rouge|perplexity|coverage|confidence|samples?|images?|users?|requests?|ms|seconds?|fps|parameters?)\b/i;
const PERCENT = /(?<![\w.])\d{1,3}(?:\.\d+)?\s?%/g;
const DECIMAL = /(?<![\w.])\d+\.\d{2,}(?![\w.])/g;
const DOCUMENT = /(^|\/)(readme|results?|benchmarks?|evaluation|metrics|changelog|docs?)[^/]*\.(md|markdown|txt|rst)$|(^|\/)docs\/.*\.(md|markdown|txt|rst)$/i;

/** True for a path that is a document worth reading for figures. */
export const isDocument = (path) => DOCUMENT.test(String(path ?? ""));

/**
 * @param {string} path
 * @param {string[]} lines the file, one entry per line (line 1 is index 0)
 * @param {{max?: number}} options
 * @returns {{path: string, line: number, text: string, figures: string[]}[]}
 */
export function figuresIn(path, lines, { max = 12 } = {}) {
  const found = [];
  (lines ?? []).forEach((raw, index) => {
    if (found.length >= max) return;
    const text = String(raw ?? "").replace(/\s+/g, " ").replace(/[|*`_>#]+/g, " ").trim();
    if (text.length < 6) return;
    const percents = text.match(PERCENT) ?? [];
    // The digits of a percentage ("96.75" in "96.75%") are the same figure, not a second one.
    const inPercent = new Set(percents.map((figure) => figure.replace(/[%\s]/g, "")));
    const decimals = MEASURE.test(text) ? (text.match(DECIMAL) ?? []).filter((figure) => !inPercent.has(figure)) : [];
    const figures = [...new Set([...percents.map((figure) => figure.replace(/\s/g, "")), ...decimals])];
    if (figures.length === 0) return;
    found.push({ path, line: index + 1, text: text.slice(0, 160), figures });
  });
  return found;
}

/** How many distinct figures a set of findings states. */
export const countFigures = (findings) => new Set(findings.flatMap((item) => item.figures)).size;
