export type CheckItem = { id: string; label: string };

type Props = {
  legend: string;
  items: CheckItem[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
};

/** A labelled group of checkboxes over a set of ids. */
export function CheckList({ legend, items, selected, onChange, disabled = false }: Props) {
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <fieldset className="grid gap-1">
      <legend className="text-xs font-bold text-ink-2">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {items.map((item) => (
          <label key={item.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(item.id)}
              disabled={disabled}
              onChange={() => toggle(item.id)}
            />
            {item.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
