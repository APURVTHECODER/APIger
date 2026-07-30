import { cn } from "@/lib/utils";

const STYLES: Record<string, string> = {
  high: "border-critical/30 bg-critical/10 text-critical",
  medium: "border-warn/30 bg-warn/10 text-warn",
  low: "border-info/30 bg-info/10 text-info",
};

export function SeverityBadge({
  severity,
  className,
}: {
  severity: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-sm border px-1.5 font-mono text-[10px] uppercase tracking-widest",
        STYLES[severity] ?? "border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      {severity}
    </span>
  );
}

const METHOD_TONE: Record<string, string> = {
  GET: "text-info",
  POST: "text-ok",
  PUT: "text-warn",
  PATCH: "text-warn",
  DELETE: "text-critical",
};

export function MethodTag({ method }: { method: string }) {
  const upper = method.toUpperCase();
  return (
    <span
      className={cn(
        "font-mono text-[11px] font-medium tracking-wide",
        METHOD_TONE[upper] ?? "text-muted-foreground",
      )}
    >
      {upper}
    </span>
  );
}
