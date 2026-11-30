"use client";

import { useEffect } from "react";

export interface DevToolsKeyEventLike {
  key?: string;
  code?: string;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Returns true if a keyboard event corresponds to browser DevTools / Inspect / View Source shortcuts
 * on macOS (Cmd+Option+I/J/C/U, Cmd+Shift+C), Windows, or Linux (F12, Ctrl+Shift+I/J/C, Ctrl+U).
 */
export function isInspectShortcut(e: DevToolsKeyEventLike): boolean {
  const key = (e.key ?? "").toLowerCase();
  const code = e.code ?? "";
  const isF12 = e.key === "F12" || code === "F12" || e.keyCode === 123;
  if (isF12) return true;

  const isKey = (letter: string, keyCodeNum: number) =>
    key === letter || code === `Key${letter.toUpperCase()}` || e.keyCode === keyCodeNum;

  // Windows / Linux: Ctrl+Shift+I / J / C, or Ctrl+U
  if (e.ctrlKey && e.shiftKey && (isKey("i", 73) || isKey("j", 74) || isKey("c", 67))) {
    return true;
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && isKey("u", 85)) {
    return true;
  }

  // macOS: Cmd+Option+I / J / C / U, or Cmd+Shift+C
  if (
    e.metaKey &&
    e.altKey &&
    (isKey("i", 73) || isKey("j", 74) || isKey("c", 67) || isKey("u", 85))
  ) {
    return true;
  }
  if (e.metaKey && e.shiftKey && isKey("c", 67)) {
    return true;
  }
  if (e.metaKey && !e.shiftKey && !e.altKey && isKey("u", 85)) {
    return true;
  }

  return false;
}

/**
 * Global guard mounted in RootLayout to disable right-click context menu ("Inspect")
 * and DevTools / View Source keyboard shortcuts across the entire application.
 */
export function ContextGuard() {
  useEffect(() => {
    function handleContextMenu(e: MouseEvent) {
      e.preventDefault();
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (isInspectShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }

    document.addEventListener("contextmenu", handleContextMenu, { capture: true });
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener("contextmenu", handleContextMenu, { capture: true });
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, []);

  return null;
}
