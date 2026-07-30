import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";

import { AuthButton } from "@/components/auth-button";
import { CommandPalette } from "@/components/command-palette";
import { OnboardingDialog } from "@/components/onboarding-dialog";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Stream", to: "/" },
  { label: "Projects", to: "/projects" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-6 px-5">
          <Link to="/" className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-ok" />
            <span className="text-[13px] font-semibold tracking-tight">DriftGuard</span>
            <span className="rounded-sm border border-border px-1 py-px font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
              mvp
            </span>
          </Link>

          <nav className="flex items-center gap-1">
            {NAV.map((item) => {
              const active =
                item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "rounded-sm px-2 py-1 text-[13px] transition-colors",
                    active
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-4">
            <OnboardingDialog />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-7 items-center gap-8 rounded-sm border border-border bg-surface px-2 text-[12px] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
            >
              <span>Search projects &amp; endpoints</span>
              <kbd className="font-mono text-[10px] tracking-widest">⌘K</kbd>
            </button>
            <AuthButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-6">{children}</main>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
