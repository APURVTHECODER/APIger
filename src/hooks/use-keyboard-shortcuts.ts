import { useEffect, useRef } from "react";

export interface ShortcutConfig {
  key: string | string[]; // e.g., "mod+k", ["g", "s"], "?", "escape", "1"
  onAction: (e: KeyboardEvent) => void;
  preventDefault?: boolean;
}

export function useKeyboardShortcuts(shortcuts: ShortcutConfig[]) {
  // Use a ref so we don't need to re-bind event listeners if shortcuts change
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    let keySequence: string[] = [];
    let sequenceTimeout: number | undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }

      const key = event.key.toLowerCase();

      keySequence.push(key);
      window.clearTimeout(sequenceTimeout);
      sequenceTimeout = window.setTimeout(() => {
        keySequence = [];
      }, 800);

      for (const shortcut of shortcutsRef.current) {
        let match = false;

        if (Array.isArray(shortcut.key)) {
          // Sequence matching
          const seq = shortcut.key.map((k) => k.toLowerCase());
          if (
            keySequence.length >= seq.length &&
            seq.every(
              (k, i) =>
                k === keySequence[keySequence.length - seq.length + i],
            )
          ) {
            match = true;
          }
        } else {
          // Single key or modifier combination
          const keys = shortcut.key.toLowerCase().split("+");
          const mainKey = keys.pop();

          const reqMod = keys.includes("mod"); // mod means ctrl or meta
          const reqCtrl = keys.includes("ctrl");
          const reqMeta = keys.includes("meta");
          const reqShift = keys.includes("shift");
          const reqAlt = keys.includes("alt");

          if (key === mainKey) {
            const ctrlMatch = reqMod
              ? event.ctrlKey || event.metaKey
              : !!reqCtrl === event.ctrlKey;
            const metaMatch = reqMod
              ? event.ctrlKey || event.metaKey
              : !!reqMeta === event.metaKey;
            const shiftMatch = reqShift ? event.shiftKey : true;
            const altMatch = !!reqAlt === event.altKey;

            if (ctrlMatch && metaMatch && shiftMatch && altMatch) {
              match = true;
            }
          }
        }

        if (match) {
          if (shortcut.preventDefault !== false) {
            event.preventDefault();
          }
          shortcut.onAction(event);
          keySequence = [];
          return; // Trigger only one shortcut
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(sequenceTimeout);
    };
  }, []);
}
