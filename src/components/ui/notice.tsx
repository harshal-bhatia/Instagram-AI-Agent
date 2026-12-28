import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "cn";

const TONES = {
  info: { icon: Info, className: "bg-accent text-accent-foreground" },
  success: { icon: CircleCheck, className: "bg-success-soft text-success" },
  warning: { icon: TriangleAlert, className: "bg-warning-soft text-warning" },
  error: {
    icon: CircleAlert,
    className: "bg-destructive-soft text-destructive",
  },
} as const;

export function Notice({
  tone,
  action,
  className,
  children,
}: {
  tone: keyof typeof TONES;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const { icon: Icon, className: colours } = TONES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg px-3.5 py-2.5 text-sm",
        colours,
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="min-w-0">{children}</div>
      </div>
      {action}
    </div>
  );
}
