import { Keyboard } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SHORTCUTS = [
  {
    category: "Global",
    items: [
      { keys: ["⌘", "K"], description: "Search projects & endpoints" },
      { keys: ["?"], description: "Show this help dialog" },
    ],
  },
  {
    category: "Navigation",
    items: [
      { keys: ["g", "s"], description: "Go to Stream" },
      { keys: ["g", "p"], description: "Go to Projects" },
    ],
  },
  {
    category: "Project",
    items: [
      { keys: ["1"], description: "Go to Drift tab" },
      { keys: ["2"], description: "Go to Endpoints tab" },
      { keys: ["3"], description: "Go to API reference tab" },
      { keys: ["4"], description: "Go to Proxy Setup tab" },
      { keys: ["5"], description: "Go to Settings tab" },
    ],
  },
];

export function ShortcutHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-border bg-surface">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[14px]">
            <Keyboard className="size-4 text-muted-foreground" />
            Keyboard Shortcuts
          </DialogTitle>
        </DialogHeader>

        <div className="mt-2 space-y-6">
          {SHORTCUTS.map((section) => (
            <div key={section.category}>
              <h3 className="mb-3 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
                {section.category}
              </h3>
              <ul className="space-y-3">
                {section.items.map((shortcut, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between text-[13px]"
                  >
                    <span className="text-muted-foreground">
                      {shortcut.description}
                    </span>
                    <div className="flex gap-1">
                      {shortcut.keys.map((key, j) => (
                        <kbd
                          key={j}
                          className="flex min-w-[20px] items-center justify-center rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-foreground shadow-sm"
                        >
                          {key}
                        </kbd>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
