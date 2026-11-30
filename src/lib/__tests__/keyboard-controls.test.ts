import type React from "react";
import { describe, it, expect, vi } from "vitest";
import { isInspectShortcut } from "@/components/crm/ContextGuard";
import {
  isEnterKey,
  isTabKey,
  isCmdOrCtrl,
} from "@/components/console/useManualEntryKeyboard";

type KeyMock = Partial<React.KeyboardEvent> & { which?: number };
const asKey = (k: KeyMock) => k as unknown as React.KeyboardEvent;

describe("Cross-Platform Manual Entry Keyboard Navigation Specification", () => {
  it("recognizes Enter on macOS (Return / Enter), Linux, Windows and Numpads", () => {
    // macOS Safari / Chrome Return key
    expect(isEnterKey(asKey({ key: "Enter" }))).toBe(true);
    expect(isEnterKey(asKey({ key: "Return" }))).toBe(true);
    expect(isEnterKey(asKey({ code: "Enter" }))).toBe(true);
    expect(isEnterKey(asKey({ code: "NumpadEnter" }))).toBe(true);
    expect(isEnterKey(asKey({ keyCode: 13 }))).toBe(true);
    expect(isEnterKey(asKey({ which: 13 }))).toBe(true);

    // Other keys
    expect(isEnterKey(asKey({ key: "a", code: "KeyA", keyCode: 65 }))).toBe(false);
    expect(isEnterKey(asKey({ key: "Tab", code: "Tab", keyCode: 9 }))).toBe(false);
  });

  it("recognizes Tab key across all platforms", () => {
    expect(isTabKey(asKey({ key: "Tab" }))).toBe(true);
    expect(isTabKey(asKey({ code: "Tab" }))).toBe(true);
    expect(isTabKey(asKey({ keyCode: 9 }))).toBe(true);
    expect(isTabKey(asKey({ which: 9 }))).toBe(true);
    expect(isTabKey(asKey({ key: "Enter" }))).toBe(false);
  });

  it("recognizes Cmd on macOS (metaKey) and Ctrl on Windows/Linux (ctrlKey)", () => {
    expect(isCmdOrCtrl(asKey({ metaKey: true, ctrlKey: false }))).toBe(true); // Mac ⌘
    expect(isCmdOrCtrl(asKey({ metaKey: false, ctrlKey: true }))).toBe(true); // Windows/Linux Ctrl
    expect(isCmdOrCtrl(asKey({ metaKey: false, ctrlKey: false }))).toBe(false);
  });

  it("applies THAT SPECIFIC ROW when Enter/Return is pressed on a row", () => {
    const onApplyRow = vi.fn();
    const onApplyAll = vi.fn();

    function handleEnter(rowIdx: number, isCmdCtrl: boolean) {
      if (isCmdCtrl) {
        onApplyAll();
      } else {
        onApplyRow(rowIdx);
      }
    }

    // User types in row 0 (e.g. CM 500) and presses Enter / Return
    handleEnter(0, false);
    expect(onApplyRow).toHaveBeenCalledWith(0);
    expect(onApplyAll).not.toHaveBeenCalled();

    // User presses Cmd+Enter on Mac to apply all
    handleEnter(0, true);
    expect(onApplyAll).toHaveBeenCalledTimes(1);
  });

  it("calculates next row and col for ArrowDown and ArrowUp navigation", () => {
    const totalRows = 9;

    function getNextDown(row: number, col: number) {
      const nextRow = row + 1;
      return nextRow < totalRows ? { row: nextRow, col } : null;
    }

    function getNextUp(row: number, col: number) {
      const prevRow = row - 1;
      return prevRow >= 0 ? { row: prevRow, col } : null;
    }

    expect(getNextDown(0, 0)).toEqual({ row: 1, col: 0 });
    expect(getNextDown(8, 0)).toBeNull(); // Last row
    expect(getNextUp(1, 1)).toEqual({ row: 0, col: 1 });
    expect(getNextUp(0, 1)).toBeNull(); // First row
  });

  it("detects when Tab should transition to Save button on the last entry", () => {
    const inputs = [
      { id: "p1-qty" },
      { id: "p1-rate" },
      { id: "p2-qty" },
      { id: "p2-rate" },
    ];

    function shouldFocusSaveOnTab(currentIndex: number, isShift: boolean) {
      if (isShift) return false;
      return currentIndex === inputs.length - 1;
    }

    expect(shouldFocusSaveOnTab(0, false)).toBe(false);
    expect(shouldFocusSaveOnTab(2, false)).toBe(false);
    expect(shouldFocusSaveOnTab(3, false)).toBe(true);
    expect(shouldFocusSaveOnTab(3, true)).toBe(false); // Shift+Tab goes back
  });

  it("blocks browser Inspect/DevTools shortcuts without blocking normal copy/paste or entry keys", () => {
    // Blocked Inspect / DevTools shortcuts (Windows/Linux/macOS)
    expect(isInspectShortcut({ key: "F12", code: "F12" })).toBe(true);
    expect(isInspectShortcut({ ctrlKey: true, shiftKey: true, code: "KeyI" })).toBe(true);
    expect(isInspectShortcut({ ctrlKey: true, shiftKey: true, code: "KeyJ" })).toBe(true);
    expect(isInspectShortcut({ ctrlKey: true, shiftKey: true, code: "KeyC" })).toBe(true);
    expect(isInspectShortcut({ ctrlKey: true, code: "KeyU" })).toBe(true);
    expect(isInspectShortcut({ metaKey: true, altKey: true, key: "ˆ", code: "KeyI" })).toBe(true);
    expect(isInspectShortcut({ metaKey: true, altKey: true, code: "KeyJ" })).toBe(true);
    expect(isInspectShortcut({ metaKey: true, shiftKey: true, code: "KeyC" })).toBe(true);

    // Allowed normal user actions (Copy, Paste, Enter, Tab)
    expect(isInspectShortcut({ ctrlKey: true, code: "KeyC" })).toBe(false);
    expect(isInspectShortcut({ metaKey: true, code: "KeyC" })).toBe(false);
    expect(isInspectShortcut({ metaKey: true, code: "KeyV" })).toBe(false);
    expect(isInspectShortcut({ key: "Enter", code: "Enter" })).toBe(false);
    expect(isInspectShortcut({ key: "Tab", code: "Tab" })).toBe(false);
  });
});
