import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

type ComboboxProps = {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  autoFocus?: boolean;
  // When set, the list ends with an entry that keeps the typed text as is.
  customLabel?: (text: string) => string;
  // Called when the field loses focus, to tidy up what was typed.
  onCommit?: (text: string) => void;
  maxResults?: number;
};

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.,]/g, "")
    .trim();
}

// Prefix matches first, then matches at the start of a word, then the rest.
function rankOptions(options: string[], text: string, limit: number): string[] {
  const query = fold(text);
  if (!query) return options.slice(0, limit);
  const starts: string[] = [];
  const wordStarts: string[] = [];
  const contains: string[] = [];
  for (const option of options) {
    const folded = fold(option);
    if (folded.startsWith(query)) starts.push(option);
    else if (folded.includes(` ${query}`)) wordStarts.push(option);
    else if (folded.includes(query)) contains.push(option);
    if (starts.length >= limit) break;
  }
  return [...starts, ...wordStarts, ...contains].slice(0, limit);
}

type ListPosition = { top: number; left: number; width: number; maxHeight: number };

export function Combobox({
  value,
  onChange,
  options,
  placeholder,
  autoFocus,
  customLabel,
  onCommit,
  maxResults = 8,
}: ComboboxProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<ListPosition | null>(null);

  const matches = useMemo(
    () => rankOptions(options, value, maxResults),
    [options, value, maxResults],
  );
  const exactMatch = matches.some((option) => fold(option) === fold(value));
  const showCustom = Boolean(customLabel && value.trim() && !exactMatch);
  const itemCount = matches.length + (showCustom ? 1 : 0);

  // The list is drawn with fixed positioning so the dialog's scrolling
  // doesn't cut it off.
  useEffect(() => {
    if (!open) return;
    function place() {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const flip = below < 180 && above > below;
      const maxHeight = Math.min(300, flip ? above : below);
      setPosition({
        top: flip ? rect.top - 4 - maxHeight : rect.bottom + 4,
        left: rect.left,
        width: rect.width,
        maxHeight,
      });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  function pick(option: string) {
    onChange(option);
    onCommit?.(option);
    setOpen(false);
  }

  function pickIndex(index: number) {
    if (index < matches.length) pick(matches[index]);
    else if (showCustom) pick(value.trim());
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
        return;
      }
      if (itemCount === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => (index + step + itemCount) % itemCount);
    } else if (event.key === "Enter") {
      if (open && itemCount > 0) {
        event.preventDefault();
        pickIndex(Math.min(activeIndex, itemCount - 1));
      }
    } else if (event.key === "Escape") {
      if (open) {
        // Close the list, not the whole dialog.
        event.stopPropagation();
        setOpen(false);
      }
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const listVisible = open && itemCount > 0 && position !== null;

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={listVisible}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActiveIndex(0);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          onCommit?.(value);
        }}
        onKeyDown={handleKeyDown}
      />
      {listVisible &&
        createPortal(
        <ul
          id={listId}
          role="listbox"
          className="combobox-list"
          style={{
            top: position.top,
            left: position.left,
            width: position.width,
            maxHeight: position.maxHeight,
          }}
          // Keep focus in the field while clicking an option.
          onMouseDown={(event) => event.preventDefault()}
        >
          {matches.map((option, index) => (
            <li
              key={option}
              role="option"
              aria-selected={index === activeIndex}
              className={`combobox-option${index === activeIndex ? " active" : ""}`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => pick(option)}
            >
              {option}
            </li>
          ))}
          {showCustom && customLabel && (
            <li
              role="option"
              aria-selected={activeIndex === matches.length}
              className={`combobox-option combobox-option--custom${
                activeIndex === matches.length ? " active" : ""
              }`}
              onMouseEnter={() => setActiveIndex(matches.length)}
              onClick={() => pickIndex(matches.length)}
            >
              {customLabel(value.trim())}
            </li>
          )}
        </ul>,
          document.body,
        )}
    </>
  );
}
