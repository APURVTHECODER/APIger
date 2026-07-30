import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MethodTag, SeverityBadge } from "@/components/severity-badge";
import { relativeTime, type DriftEventRow } from "@/lib/queries";

function Pane({
  label,
  tone,
  value,
}: {
  label: string;
  tone: "expected" | "received";
  value: string;
}) {
  return (
    <div className="min-w-0 border border-border bg-background">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {label}
        </span>
        <span
          className={
            tone === "expected"
              ? "font-mono text-[10px] text-ok"
              : "font-mono text-[10px] text-critical"
          }
        >
          {tone === "expected" ? "contract" : "upstream"}
        </span>
      </div>
      <pre
        className={
          tone === "expected"
            ? "overflow-x-auto px-3 py-3 font-mono text-[12px] leading-relaxed text-ok"
            : "overflow-x-auto px-3 py-3 font-mono text-[12px] leading-relaxed text-critical"
        }
      >
        {value}
      </pre>
    </div>
  );
}

export function DriftDetail({
  event,
  projectName,
  onClose,
}: {
  event: DriftEventRow | null;
  projectName: string | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={event !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-3xl gap-0 border-border bg-surface p-0">
        {event && (
          <>
            <DialogHeader className="border-b border-border px-5 py-3">
              <DialogTitle className="flex items-center gap-3 text-[13px] font-medium">
                <SeverityBadge severity={event.severity} />
                <MethodTag method={event.method} />
                <span className="font-mono">{event.endpoint}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {event.status_code ?? "—"}
                </span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 px-5 py-4">
              <p className="text-[13px] text-muted-foreground">{event.message}</p>

              <dl className="grid grid-cols-2 gap-x-8 gap-y-2 border-y border-border py-3 text-[12px] sm:grid-cols-4">
                {[
                  ["Project", projectName ?? "—"],
                  ["Pointer", event.instance_path ?? "/"],
                  ["Latency", event.latency_ms === null ? "—" : `${event.latency_ms}ms`],
                  ["Observed", relativeTime(event.created_at)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      {label}
                    </dt>
                    <dd className="mt-1 font-mono">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="grid gap-3 md:grid-cols-2">
                <Pane
                  label="Expected"
                  tone="expected"
                  value={`${event.instance_path ?? "/"}\n\n${event.expected_type ?? "—"}`}
                />
                <Pane
                  label="Received"
                  tone="received"
                  value={`${event.instance_path ?? "/"}\n\n${event.actual_value ?? "—"}`}
                />
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
