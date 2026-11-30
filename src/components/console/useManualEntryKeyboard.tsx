"use client";

import React, { useCallback, useRef } from "react";

/**
 * Robust cross-platform key checks supporting:
 * - macOS (Apple Return key, ⌘ Command key)
 * - Linux (Enter key, NumpadEnter, Ctrl key)
 * - Windows (Enter key, NumpadEnter, Ctrl key)
 * - iOS / iPadOS external keyboards (Return)
 * - Android with external keyboard
 */
export function isEnterKey(e: React.KeyboardEvent): boolean {
  return (
    e.key === "Enter" ||
    e.key === "Return" ||
    e.code === "Enter" ||
    e.code === "NumpadEnter" ||
    e.keyCode === 13 ||
    (e as unknown as { which?: number }).which === 13
  );
}

export function isTabKey(e: React.KeyboardEvent): boolean {
  return (
    e.key === "Tab" ||
    e.code === "Tab" ||
    e.keyCode === 9 ||
    (e as unknown as { which?: number }).which === 9
  );
}

export function isArrowDownKey(e: React.KeyboardEvent): boolean {
  return (
    e.key === "ArrowDown" ||
    e.code === "ArrowDown" ||
    e.keyCode === 40 ||
    (e as unknown as { which?: number }).which === 40
  );
}

export function isArrowUpKey(e: React.KeyboardEvent): boolean {
  return (
    e.key === "ArrowUp" ||
    e.code === "ArrowUp" ||
    e.keyCode === 38 ||
    (e as unknown as { which?: number }).which === 38
  );
}

export function isCmdOrCtrl(e: React.KeyboardEvent): boolean {
  return Boolean(e.metaKey || e.ctrlKey);
}

export interface UseManualEntryKeyboardOptions {
  /** Apply / save the specific row at rowIdx when Enter is pressed */
  onApplyRow?: (rowIdx: number) => void | Promise<void>;
  /** Apply / save all entries when Cmd+Enter / Ctrl+Enter or Save button is triggered */
  onApplyAll: () => void | Promise<void>;
  /** Whether there is at least one non-zero / valid entry in the sheet */
  hasEntries?: boolean;
  /** Whether save operation is currently in flight */
  isSaving?: boolean;
  /** Callback when user hits Enter with zero entries */
  onEmpty?: () => void;
}

export function useManualEntryKeyboard({
  onApplyRow,
  onApplyAll,
  hasEntries = false,
  isSaving = false,
  onEmpty,
}: UseManualEntryKeyboardOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);

  const triggerApplyAll = useCallback(() => {
    if (isSaving) return;
    if (!hasEntries) {
      onEmpty?.();
      return;
    }
    void onApplyAll();
  }, [isSaving, hasEntries, onEmpty, onApplyAll]);

  const handleInputKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement>,
      rowIdx: number,
      colIdx: number
    ) => {
      // 1. Enter key (Return on Mac / Enter on Windows & Linux):
      if (isEnterKey(e)) {
        e.preventDefault();
        if (isSaving) return;

        // If Cmd+Enter (Mac) or Ctrl+Enter (Windows/Linux): Apply All entries
        if (isCmdOrCtrl(e)) {
          triggerApplyAll();
          return;
        }

        // Standard Enter/Return: Apply THAT SPECIFIC ROW immediately!
        if (onApplyRow) {
          void onApplyRow(rowIdx);
        } else {
          triggerApplyAll();
        }
        return;
      }

      // 2. Tab key (Cross-platform: Mac, Linux, Windows):
      if (isTabKey(e)) {
        const root = containerRef.current;
        if (!root) return;

        const allInputs = Array.from(
          root.querySelectorAll<HTMLInputElement>('input[data-manual-input="true"]')
        ).filter((el) => !el.disabled && el.offsetParent !== null);

        const currentIndex = allInputs.indexOf(e.currentTarget);
        if (currentIndex === -1) return;

        if (!e.shiftKey) {
          // If on the very last manual entry, tab directly to the Save / Apply button
          if (currentIndex === allInputs.length - 1) {
            if (saveButtonRef.current) {
              e.preventDefault();
              saveButtonRef.current.focus();
            }
          }
          // Otherwise, browser naturally advances to allInputs[currentIndex + 1]
        } else {
          // Shift+Tab: If on the very first manual entry, jump back to note/reason input
          if (currentIndex === 0) {
            if (noteInputRef.current) {
              e.preventDefault();
              noteInputRef.current.focus();
              noteInputRef.current.select();
            }
          }
        }
        return;
      }

      // 3. ArrowDown: Navigate down to the same column on the next row
      if (isArrowDownKey(e)) {
        const root = containerRef.current;
        if (!root) return;
        const target = root.querySelector<HTMLInputElement>(
          `input[data-manual-input="true"][data-row-idx="${rowIdx + 1}"][data-col-idx="${colIdx}"]`
        );
        if (target) {
          e.preventDefault();
          target.focus();
          target.select();
        }
        return;
      }

      // 4. ArrowUp: Navigate up to the same column on the previous row
      if (isArrowUpKey(e)) {
        const root = containerRef.current;
        if (!root) return;
        const target = root.querySelector<HTMLInputElement>(
          `input[data-manual-input="true"][data-row-idx="${rowIdx - 1}"][data-col-idx="${colIdx}"]`
        );
        if (target) {
          e.preventDefault();
          target.focus();
          target.select();
        }
        return;
      }
    },
    [isSaving, onApplyRow, triggerApplyAll]
  );

  const handleSaveButtonKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (isTabKey(e)) {
        const root = containerRef.current;
        if (!root) return;

        const allInputs = Array.from(
          root.querySelectorAll<HTMLInputElement>('input[data-manual-input="true"]')
        ).filter((el) => !el.disabled && el.offsetParent !== null);

        if (!allInputs.length) return;

        if (!e.shiftKey) {
          // Tab on Save button loops back to first manual input
          e.preventDefault();
          allInputs[0].focus();
          allInputs[0].select();
        } else {
          // Shift+Tab on Save button goes back to last manual input
          e.preventDefault();
          const last = allInputs[allInputs.length - 1];
          last.focus();
          last.select();
        }
      }
    },
    []
  );

  const handleNoteKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (isEnterKey(e)) {
        e.preventDefault();
        triggerApplyAll();
        return;
      }
      if (isTabKey(e) && !e.shiftKey) {
        const root = containerRef.current;
        if (!root) return;
        const first = root.querySelector<HTMLInputElement>(
          'input[data-manual-input="true"]'
        );
        if (first) {
          e.preventDefault();
          first.focus();
          first.select();
        }
      }
    },
    [triggerApplyAll]
  );

  const handleInputFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      e.currentTarget.select();
    },
    []
  );

  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (isCmdOrCtrl(e) && isEnterKey(e)) {
        e.preventDefault();
        triggerApplyAll();
      }
    },
    [triggerApplyAll]
  );

  return {
    containerRef,
    saveButtonRef,
    noteInputRef,
    triggerApplyAll,
    handleInputKeyDown,
    handleSaveButtonKeyDown,
    handleNoteKeyDown,
    handleInputFocus,
    handleContainerKeyDown,
  };
}
