export function BarList({
  items,
}: {
  items: { label: string; value: number }[];
}) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((item) => (
        <li key={item.label} className="flex flex-col gap-1.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span>{item.label}</span>
            <span className="font-medium tabular-nums">
              {item.value.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="h-2" aria-hidden>
            <div
              className="h-full min-w-1 rounded-r-sm bg-chart-1"
              style={{ width: `${(item.value / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
