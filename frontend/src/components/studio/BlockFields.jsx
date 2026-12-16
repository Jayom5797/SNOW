import { HEAT_LIMITS, LAYER_CARD_LIMITS } from "../../../../shared/tour-schema.js";

// The inspector's fields for the designed blocks (result card, step cards, figures) and for the heat spot on a picture. Each change goes
// to `onChange(patch, group)`; lib/layers.js (updateBlock) cuts it to the schema's limits, so a long paste can never make a tour invalid.
const C = LAYER_CARD_LIMITS;

function Field({ label, children }) {
  return (
    <label className="stage-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function ListHeader({ title, count, max, onAdd, disabled, addLabel }) {
  return (
    <div className="stage-field stage-field--row">
      <span>{title}</span>
      <button type="button" className="studio-btn studio-btn--small" onClick={onAdd} disabled={disabled || count >= max} aria-label={addLabel}>
        Add
      </button>
      <span className="stage-field__note">
        {count} of {max}
      </span>
    </div>
  );
}

function RemoveButton({ onClick, disabled, label }) {
  return (
    <button type="button" className="studio-btn studio-btn--small studio-btn--danger" onClick={onClick} disabled={disabled} aria-label={label}>
      Remove
    </button>
  );
}

export function BlockFields({ layer, disabled, onChange }) {
  const key = layer.key;
  const replace = (list, index, patch) => list.map((item, i) => (i === index ? { ...item, ...patch } : item));
  const without = (list, index) => list.filter((_, i) => i !== index);

  if (layer.kind === "result") {
    const rows = layer.rows ?? [];
    const set = (patch, field) => onChange(patch, `block:${key}:${field}`);
    return (
      <div data-testid="block-fields" data-kind="result">
        <Field label="Heading">
          <input type="text" value={layer.heading ?? ""} maxLength={C.heading} onChange={(event) => set({ heading: event.target.value }, "heading")} autoComplete="off" disabled={disabled} aria-label="Result heading" />
        </Field>
        <Field label="Badge">
          <input type="text" value={layer.badge ?? ""} maxLength={C.badge} placeholder="For example: Confident" onChange={(event) => set({ badge: event.target.value }, "badge")} autoComplete="off" disabled={disabled} aria-label="Result badge" />
        </Field>
        <Field label="Note">
          <input type="text" value={layer.note ?? ""} maxLength={C.note} placeholder="One line under the bars" onChange={(event) => set({ note: event.target.value }, "note")} autoComplete="off" disabled={disabled} aria-label="Result note" />
        </Field>
        <ListHeader title="Rows" count={rows.length} max={C.maxRows} disabled={disabled} addLabel="Add a row" onAdd={() => set({ rows: [...rows, { label: "New row", value: 50, text: "50%" }] }, "rows")} />
        {rows.map((row, i) => (
          <fieldset key={i} className="stage-motion" disabled={disabled} data-testid={`result-row-${i}`}>
            <legend>Row {i + 1}</legend>
            <Field label="Label">
              <input type="text" value={row.label} maxLength={C.label} onChange={(event) => set({ rows: replace(rows, i, { label: event.target.value }) }, `row-label-${i}`)} aria-label={`Row ${i + 1} label`} autoComplete="off" />
            </Field>
            <Field label="Figure">
              <input type="text" value={row.text} maxLength={C.figure} onChange={(event) => set({ rows: replace(rows, i, { text: event.target.value }) }, `row-text-${i}`)} aria-label={`Row ${i + 1} figure`} autoComplete="off" />
            </Field>
            {/^\s*\d+(?:\.\d+)?\s*%\s*$/.test(row.text) ? (
              <p className="stage-field__note">The bar follows the figure.</p>
            ) : (
              <Field label="Bar">
                <input type="range" min="0" max="100" step="1" value={row.value} onChange={(event) => set({ rows: replace(rows, i, { value: Number(event.target.value) }) }, `row-bar-${i}`)} aria-label={`Row ${i + 1} bar length`} />
              </Field>
            )}
            <RemoveButton disabled={disabled || rows.length <= 1} label={`Remove row ${i + 1}`} onClick={() => set({ rows: without(rows, i) }, "rows")} />
          </fieldset>
        ))}
      </div>
    );
  }

  if (layer.kind === "steps") {
    const items = layer.items ?? [];
    const set = (patch, field) => onChange(patch, `block:${key}:${field}`);
    return (
      <div data-testid="block-fields" data-kind="steps">
        <Field label="Columns">
          <select value={layer.columns ?? ""} onChange={(event) => set({ columns: event.target.value === "" ? null : Number(event.target.value) }, "columns")} disabled={disabled} aria-label="Step columns">
            <option value="">Automatic</option>
            {[2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <ListHeader title="Steps" count={items.length} max={C.maxSteps} disabled={disabled} addLabel="Add a step" onAdd={() => set({ items: [...items, { label: "New step" }] }, "items")} />
        {items.map((item, i) => (
          <fieldset key={i} className="stage-motion" disabled={disabled} data-testid={`step-${i}`}>
            <legend>Step {i + 1}</legend>
            <Field label="Label">
              <input type="text" value={item.label ?? ""} maxLength={C.label} onChange={(event) => set({ items: replace(items, i, { label: event.target.value }) }, `step-label-${i}`)} aria-label={`Step ${i + 1} label`} autoComplete="off" />
            </Field>
            <Field label="Detail">
              <input type="text" value={item.detail ?? ""} maxLength={C.detail} onChange={(event) => set({ items: replace(items, i, { detail: event.target.value }) }, `step-detail-${i}`)} aria-label={`Step ${i + 1} detail`} autoComplete="off" />
            </Field>
            <RemoveButton disabled={disabled || items.length <= C.minSteps} label={`Remove step ${i + 1}`} onClick={() => set({ items: without(items, i) }, "items")} />
          </fieldset>
        ))}
      </div>
    );
  }

  const items = layer.items ?? [];
  const set = (patch, field) => onChange(patch, `block:${key}:${field}`);
  return (
    <div data-testid="block-fields" data-kind="stats">
      <ListHeader title="Figures" count={items.length} max={C.maxStats} disabled={disabled} addLabel="Add a figure" onAdd={() => set({ items: [...items, { value: "0", label: "New figure" }] }, "items")} />
      {items.map((item, i) => (
        <fieldset key={i} className="stage-motion" disabled={disabled} data-testid={`stat-${i}`}>
          <legend>Figure {i + 1}</legend>
          <Field label="Figure">
            <input type="text" value={item.value ?? ""} maxLength={C.figure} onChange={(event) => set({ items: replace(items, i, { value: event.target.value }) }, `stat-value-${i}`)} aria-label={`Figure ${i + 1}`} autoComplete="off" />
          </Field>
          <Field label="Label">
            <input type="text" value={item.label ?? ""} maxLength={C.label} onChange={(event) => set({ items: replace(items, i, { label: event.target.value }) }, `stat-label-${i}`)} aria-label={`Figure ${i + 1} label`} autoComplete="off" />
          </Field>
          <RemoveButton disabled={disabled || items.length <= 1} label={`Remove figure ${i + 1}`} onClick={() => set({ items: without(items, i) }, "items")} />
        </fieldset>
      ))}
    </div>
  );
}

/** A heat spot on a picture: where a model might look, drawn in the video as an illustration and labelled so. */
export function HeatFields({ layer, disabled, onHeat }) {
  const heat = layer.heat ?? null;
  const set = (patch) => onHeat({ ...(heat ?? { x: 50, y: 50, r: 20 }), ...patch });
  return (
    <fieldset className="stage-motion" disabled={disabled} data-testid="heat-fields">
      <legend>Heat spot</legend>
      <label className="stage-field stage-field--row">
        <input type="checkbox" checked={heat !== null} onChange={(event) => onHeat(event.target.checked ? { x: 50, y: 50, r: 20 } : null)} aria-label="Show a heat spot on this picture" />
        <span>Show a heat spot</span>
      </label>
      {heat ? (
        <>
          <Field label="Across">
            <input type="range" min="0" max="100" step="1" value={heat.x} onChange={(event) => set({ x: Number(event.target.value) })} aria-label="Heat spot, across the picture" />
          </Field>
          <Field label="Down">
            <input type="range" min="0" max="100" step="1" value={heat.y} onChange={(event) => set({ y: Number(event.target.value) })} aria-label="Heat spot, down the picture" />
          </Field>
          <Field label="Size">
            <input type="range" min={HEAT_LIMITS.minRadius} max={HEAT_LIMITS.maxRadius} step="1" value={heat.r} onChange={(event) => set({ r: Number(event.target.value) })} aria-label="Heat spot size" />
          </Field>
          <p className="stage-field__note">An illustration of where a model might look. The video labels it as one.</p>
        </>
      ) : null}
    </fieldset>
  );
}
