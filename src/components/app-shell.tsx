import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { ShieldAlert, Sun, Moon, Monitor, Menu, Search, HelpCircle } from "lucide-react";

import { useTheme } from "@/hooks/use-theme";

import { AuthButton } from "@/components/auth-button";
import { CommandPalette } from "@/components/command-palette";
import { OnboardingDialog } from "@/components/onboarding-dialog";
import { ShortcutHelp } from "@/components/shortcut-help";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { cn } from "@/lib/utils";

const NAV = [
  { label: "Stream", to: "/" },
  { label: "Projects", to: "/projects" },
];

function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const toggleTheme = () => {
    if (theme === "dark") setTheme("light");
    else if (theme === "light") setTheme("system");
    else setTheme("dark");
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-surface text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
      title={`Theme: ${theme}`}
    >
      {theme === "dark" && <Moon className="size-3.5" />}
      {theme === "light" && <Sun className="size-3.5" />}
      {theme === "system" && <Monitor className="size-3.5" />}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();

  useKeyboardShortcuts([
    {
      key: "mod+k",
      onAction: () => setPaletteOpen((open) => !open),
    },
    {
      key: ["g", "s"],
      onAction: () => navigate({ to: "/" }),
    },
    {
      key: ["g", "p"],
      onAction: () => navigate({ to: "/projects" }),
    },
    {
      key: "?",
      onAction: () => setHelpOpen((open) => !open),
    },
  ]);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-4 md:gap-6 px-5">
          <div className="md:hidden">
            <Sheet>
              <SheetTrigger asChild>
                <button aria-label="Open menu" className="p-1 -ml-1 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors">
                  <Menu className="size-5" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] sm:w-[350px]">
                <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                <div className="flex flex-col gap-6 mt-6">
                  <nav className="flex flex-col gap-2">
                    {NAV.map((item) => {
                      const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={cn(
                            "rounded-sm px-3 py-2 text-[14px] transition-colors",
                            active
                              ? "bg-accent text-foreground font-medium"
                              : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                          )}
                        >
                          {item.label}
                        </Link>
                      );
                    })}
                  </nav>
                </div>
              </SheetContent>
            </Sheet>
          </div>

          <Link to="/" className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-ok" />
            <span className="text-[13px] font-semibold tracking-tight hidden sm:inline-block">DriftGuard</span>
            <span className="rounded-sm border border-border px-1 py-px font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
              mvp
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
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

          <div className="ml-auto flex items-center gap-2 md:gap-4">
            <div className="hidden md:block">
              <OnboardingDialog />
            </div>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center justify-center size-8 md:size-auto md:h-7 md:gap-8 rounded-sm border border-transparent md:border-border bg-transparent md:bg-surface md:px-2 text-muted-foreground transition-colors hover:md:border-border-strong hover:text-foreground"
              aria-label="Search"
            >
              <Search className="size-4 md:hidden" />
              <span className="hidden md:inline text-[12px]">Search projects &amp; endpoints</span>
              <kbd className="hidden md:inline font-mono text-[10px] tracking-widest">⌘K</kbd>
            </button>
            <ThemeToggle />
            <AuthButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-6">{children}</main>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ShortcutHelp open={helpOpen} onOpenChange={setHelpOpen} />

      <button
        type="button"
        onClick={() => setHelpOpen(true)}
        className="fixed bottom-4 right-4 flex size-7 items-center justify-center rounded-full border border-border bg-surface text-muted-foreground shadow-sm transition-colors hover:border-border-strong hover:text-foreground"
        title="Keyboard shortcuts (?)"
      >
        <HelpCircle className="size-3.5" />
      </button>
    </div>
  );
}
