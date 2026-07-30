import { useState } from "react";
import { ShieldAlert, Terminal, CheckCircle2, AlertCircle, ArrowRight, Zap, Sparkles, Check, Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export function LandingPage() {
  const [isSignUp, setIsSignUp] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
        });
        if (error) throw error;
        if (data.user && !data.session) {
          toast.success("Verification email sent! Please check your inbox.");
        } else if (data.session) {
          toast.success("Account created successfully!");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Signed in successfully!");
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const copyUrl = () => {
    navigator.clipboard.writeText("https://driftguard.dev/api/public/proxy/YOUR_PROJECT_ID/v1/users");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen bg-background text-foreground grid-backdrop">
      {/* Header */}
      <header className="border-b border-border bg-background/80 backdrop-blur sticky top-0 z-50">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between px-6">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-ok" />
            <span className="text-sm font-semibold tracking-tight">DriftGuard</span>
            <span className="rounded-sm border border-border px-1 py-px font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
              beta
            </span>
          </div>
          <div className="flex items-center gap-4">
            <a href="#features" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Features
            </a>
            <a href="#demo" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Interactive Demo
            </a>
            <Button variant="outline" size="sm" onClick={() => setIsSignUp(false)} className="h-8 text-xs">
              Sign In
            </Button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="mx-auto max-w-[1200px] px-6 py-12 lg:py-20">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
          
          {/* Left Column: Value Proposition */}
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 font-mono text-[10px] text-ok">
              <Sparkles className="size-3" />
              <span>Out-of-band contract drift detection</span>
            </div>
            
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight">
              Detect OpenAPI contract drift in real time.
            </h1>
            
            <p className="text-[14px] sm:text-[16px] text-muted-foreground leading-relaxed max-w-xl">
              DriftGuard proxies your development and staging API traffic, validating request and response payloads out of band. **Zero added latency** in your request path.
            </p>

            <div className="space-y-3 pt-2">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                How it works — Prefix your API URL
              </p>
              <div className="flex items-center gap-2 border border-border bg-surface p-2.5 rounded-sm max-w-xl">
                <Terminal className="size-4 text-muted-foreground shrink-0" />
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-foreground">
                  curl -s "https://driftguard.dev/api/public/proxy/YOUR_PROJECT_ID/v1/users"
                </code>
                <button
                  onClick={copyUrl}
                  type="button"
                  className="text-muted-foreground hover:text-foreground transition-colors p-1"
                  title="Copy proxy example"
                >
                  {copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Embedded Sign Up/Login Card */}
          <div className="lg:col-span-5">
            <div className="border border-border bg-surface/50 backdrop-blur p-6 sm:p-8 rounded-sm shadow-xl space-y-6 max-w-md mx-auto">
              <div className="space-y-1.5">
                <h2 className="text-[18px] font-semibold tracking-tight">
                  {isSignUp ? "Create your free account" : "Welcome back"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {isSignUp 
                    ? "Start monitoring your API schemas in minutes." 
                    : "Sign in to access your drift stream dashboard."}
                </p>
              </div>

              <form onSubmit={handleAuth} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Work Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="bg-background border-border"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    className="bg-background border-border"
                  />
                </div>
                <Button type="submit" disabled={loading} className="w-full h-10 gap-1 text-xs">
                  {loading ? "Loading..." : isSignUp ? "Get Started Free" : "Sign In"}
                  <ArrowRight className="size-3.5" />
                </Button>
              </form>

              <div className="border-t border-border/80 pt-4 text-center">
                <button
                  type="button"
                  onClick={() => setIsSignUp(!isSignUp)}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors underline"
                >
                  {isSignUp ? "Already have an account? Sign in" : "Need a new account? Sign up"}
                </button>
              </div>
            </div>
          </div>

        </div>

        {/* Live Demo Comparison Graphic */}
        <section id="demo" className="mt-24 border border-border bg-surface p-6 sm:p-8 rounded-sm">
          <div className="mb-6 space-y-1">
            <h3 className="text-sm font-semibold tracking-tight flex items-center gap-1.5">
              <Zap className="size-4 text-warn" /> Real-time Schema Drift Detection
            </h3>
            <p className="text-xs text-muted-foreground">
              DriftGuard automatically scans request/response JSON shapes against the OpenAPI schema spec.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2 font-mono text-xs">
            {/* Spec (Expected) */}
            <div className="border border-border bg-background p-4 rounded-sm space-y-3">
              <div className="flex justify-between items-center border-b border-border pb-2 text-[10px] text-muted-foreground uppercase tracking-wider">
                <span>Expected OpenAPI Contract</span>
                <span className="text-ok">schema</span>
              </div>
              <pre className="text-ok overflow-x-auto leading-relaxed max-h-60">
{`properties:
  id:
    type: string
  status:
    type: string
    enum: [active, pending, suspended]
  retry_count:
    type: integer`}
              </pre>
            </div>

            {/* Actual (Received) */}
            <div className="border border-border bg-background p-4 rounded-sm space-y-3">
              <div className="flex justify-between items-center border-b border-border pb-2 text-[10px] text-muted-foreground uppercase tracking-wider">
                <span>Upstream Upstream Response</span>
                <span className="text-critical">mismatch detected</span>
              </div>
              <pre className="text-foreground overflow-x-auto leading-relaxed max-h-60">
{`{
  "id": "ch_3M49a2",
  "status": `}<span className="bg-critical/20 text-critical border border-critical/30 px-1 rounded">"active_retry"</span>{`, // ⚠️ Enum violation
  "retry_count": `}<span className="bg-critical/20 text-critical border border-critical/30 px-1 rounded">"5"</span>{` // ⚠️ Type mismatch (got string)
}`}
              </pre>
            </div>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="mt-24">
          <div className="mb-10 text-center space-y-1">
            <h2 className="text-[20px] font-semibold tracking-tight">Built for performance-focused dev teams</h2>
            <p className="text-[13px] text-muted-foreground">Catch breaking changes before your users do, with zero operational overhead.</p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: <CheckCircle2 className="size-5 text-ok" />,
                title: "Validation Detached",
                description: "Drift is processed in background queues, ensuring your primary API calls have exactly zero milliseconds of overhead."
              },
              {
                icon: <Terminal className="size-5 text-warn" />,
                title: "Import Postman & OpenAPI",
                description: "Upload OpenAPI JSON/YAML, URLs, or directly paste Postman Collections. We automatically compile them into schema validators."
              },
              {
                icon: <AlertCircle className="size-5 text-critical" />,
                title: "Instant Webhooks",
                description: "Automatically stream drift events to Slack webhook alerts, Discord webhooks, or Resend email notifications."
              }
            ].map((f, i) => (
              <div key={i} className="border border-border bg-surface p-5 rounded-sm space-y-3">
                <div className="flex items-center gap-3">
                  {f.icon}
                  <h4 className="text-[13px] font-semibold tracking-tight">{f.title}</h4>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{f.description}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border mt-20 bg-surface/30">
        <div className="mx-auto max-w-[1200px] px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-ok" />
            <span>&copy; {new Date().getFullYear()} DriftGuard. All rights reserved.</span>
          </div>
          <div className="flex gap-4">
            <a href="#" className="hover:text-foreground">Privacy Policy</a>
            <a href="#" className="hover:text-foreground">Terms of Service</a>
            <a href="mailto:support@driftguard.dev" className="hover:text-foreground">Support</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
