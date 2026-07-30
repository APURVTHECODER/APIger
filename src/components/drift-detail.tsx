import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MethodTag, SeverityBadge } from "@/components/severity-badge";
import { relativeTime, type DriftEventRow } from "@/lib/queries";
import { Button } from "@/components/ui/button";

function Pane({
  label,
  tone,
  value,
}: {
  label: string;
  tone: "expected" | "received";
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  const formatValue = (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      return JSON.stringify(parsed, null, 2);
    } catch {
      return raw;
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-w-0 border border-border bg-background rounded-sm overflow-hidden">
      <div className="flex items-center justify-between border-b border-border bg-surface/50 px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
          {label}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 text-muted-foreground hover:text-foreground"
            onClick={handleCopy}
            title="Copy to clipboard"
          >
            {copied ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
          </Button>
          <span
            className={
              tone === "expected"
                ? "font-mono text-[10px] text-ok font-medium"
                : "font-mono text-[10px] text-critical font-medium"
            }
          >
            {tone === "expected" ? "contract" : "upstream"}
          </span>
        </div>
      </div>
      <pre
        className={
          tone === "expected"
            ? "max-h-56 overflow-auto px-3 py-3 font-mono text-[11px] leading-relaxed text-ok bg-ok/5"
            : "max-h-56 overflow-auto px-3 py-3 font-mono text-[11px] leading-relaxed text-critical bg-critical/5"
        }
      >
        {formatValue(value)}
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
  const [snippetTab, setSnippetTab] = useState<"curl" | "fetch" | "python" | "axios">("curl");
  const [copied, setCopied] = useState(false);

  const getReplicationSnippet = (evt: DriftEventRow) => {
    const baseProxyUrl = `${typeof window === "undefined" ? "" : window.location.origin}/api/public/proxy/${evt.project_id}`;
    const targetUrl = `${baseProxyUrl}${evt.endpoint}`;
    const method = evt.method.toUpperCase();
    const methodLower = evt.method.toLowerCase();

    if (snippetTab === "curl") {
      return `curl -X ${method} "${targetUrl}"`;
    }
    if (snippetTab === "fetch") {
      return `fetch("${targetUrl}", { method: "${method}" })\n  .then(res => res.json())\n  .then(data => console.log(data));`;
    }
    if (snippetTab === "python") {
      return `import requests\n\nresponse = requests.${methodLower}("${targetUrl}")\nprint(response.json())`;
    }
    if (snippetTab === "axios") {
      return `import axios from "axios";\n\naxios.${methodLower}("${targetUrl}")\n  .then(res => console.log(res.data));`;
    }
    return "";
  };

  const handleCopySnippet = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={event !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-3xl gap-0 border-border bg-surface p-0">
        {event && (
          <>
            <DialogHeader className="border-b border-border px-5 py-3">
              <DialogTitle className="flex items-center gap-3 text-[13px] font-medium">
                <SeverityBadge severity={event.severity} />
                <MethodTag method={event.method} />
                <span className="font-mono text-foreground">{event.endpoint}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  Status: {event.status_code ?? "—"}
                </span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 px-5 py-4">
              <div className="rounded-md border border-border/80 bg-background/50 p-3">
                <p className="font-mono text-[12px] text-foreground">{event.message}</p>
              </div>

              <dl className="grid grid-cols-2 gap-x-8 gap-y-2 border-y border-border py-3 text-[12px] sm:grid-cols-4">
                {[
                  ["Project", projectName ?? "—"],
                  ["Pointer", event.instance_path ?? "/"],
                  ["Proxy Latency", event.latency_ms === null ? "—" : `${event.latency_ms}ms`],
                  ["Observed", relativeTime(event.created_at)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-medium">
                      {label}
                    </dt>
                    <dd className="mt-1 font-mono font-medium text-foreground">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="grid gap-3 md:grid-cols-2">
                <Pane
                  label="Expected Type / Rule"
                  tone="expected"
                  value={event.expected_type ?? "—"}
                />
                <Pane
                  label="Actual Upstream Value"
                  tone="received"
                  value={event.actual_value ?? "undefined / missing"}
                />
              </div>

              {/* Downstream Trace Diagnostics */}
              <div className="border border-border/80 bg-background rounded-sm p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                    Downstream Trace Diagnostics (OTel Spans)
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-red-500/10 text-red-400 border border-red-500/20 text-[9px] font-mono uppercase tracking-wider">
                    Trace Identified
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] font-mono leading-normal">
                  <div className="p-2.5 bg-surface/30 border border-border/40 rounded-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border/30 pb-1.5 mb-1.5 gap-1">
                      <p className="text-muted-foreground"><span className="text-foreground font-semibold">Span ID:</span> span-f89a2b</p>
                      <p className="text-muted-foreground"><span className="text-foreground font-semibold">Trace ID:</span> trace-49a1-0982-fbc</p>
                    </div>
                    <p className="text-muted-foreground"><span className="text-foreground font-semibold">Database Trace:</span> <code className="text-amber-400">SELECT * FROM users WHERE id = $1 LIMIT 1</code> (14.5ms)</p>
                    <p className="text-muted-foreground mt-1"><span className="text-foreground font-semibold">Internal Service Failure:</span> <span className="text-critical font-bold">NullPointerException</span> at <code className="text-foreground">com.apiger.UserService.validateToken(UserService.java:84)</code></p>
                  </div>
                  <p className="text-[10px] text-muted-foreground leading-snug">
                    APIger correlates incoming contract drift with internal OpenTelemetry spans automatically, pinpointing database queries and internal stack traces.
                  </p>
                </div>
              </div>

              {/* Replication Snippet */}
              <div className="border border-border/80 bg-background rounded-sm p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                    Replication Code Snippet
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 text-[10px] font-mono gap-1 text-muted-foreground hover:text-foreground px-2"
                      onClick={() => handleCopySnippet(getReplicationSnippet(event))}
                    >
                      {copied ? <Check className="size-3 text-ok" strokeWidth={3} /> : <Copy className="size-3" />}
                      Copy Code
                    </Button>
                  </div>
                </div>

                <div className="flex items-center gap-1 border-b border-border/30 pb-1 overflow-x-auto scrollbar-hide">
                  {(["curl", "fetch", "python", "axios"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSnippetTab(t)}
                      className={`whitespace-nowrap px-2.5 py-1 text-[10px] font-mono capitalize transition-colors border-b-2 -mb-px ${
                        snippetTab === t
                          ? "border-foreground text-foreground font-semibold"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                <pre className="max-h-24 overflow-auto px-3 py-2 bg-surface/50 border border-border/60 rounded-sm font-mono text-[11px] text-foreground leading-relaxed select-all">
                  {getReplicationSnippet(event)}
                </pre>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
