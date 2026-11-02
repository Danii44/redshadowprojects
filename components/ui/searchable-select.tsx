"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export interface SearchableSelectOption {
  value: string;
  label: string;
  keywords?: string;
}

interface SearchableSelectProps {
  ariaLabel: string;
  options: readonly SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  resetLabel: string;
}

export function SearchableSelect({
  ariaLabel,
  options,
  value,
  onChange,
  placeholder,
  resetLabel,
}: SearchableSelectProps) {
  const componentId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const filteredOptions = options.filter((option) =>
    `${option.label} ${option.keywords ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const menuOptions = [
    { value: "", label: resetLabel },
    ...filteredOptions,
  ];
  const selectedLabel =
    value === ""
      ? resetLabel
      : options.find((option) => option.value === value)?.label ?? "";

  const closeMenu = () => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        closeMenu();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  const selectOption = (option: SearchableSelectOption) => {
    onChange(option.value);
    closeMenu();
  };

  return (
    <div className="relative w-full" ref={rootRef}>
      <div className="flex h-11 w-full items-center rounded-xl border border-border bg-card text-sm font-semibold text-foreground outline-none transition focus-within:border-red focus-within:ring-2 focus-within:ring-red-border">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${componentId}-listbox`}
          aria-activedescendant={
            open && menuOptions.length
              ? `${componentId}-option-${activeIndex}`
              : undefined
          }
          autoComplete="off"
          placeholder={placeholder}
          value={open ? query : selectedLabel}
          onFocus={() => {
            setQuery("");
            setActiveIndex(0);
            setOpen(true);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeMenu();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) =>
                Math.min(index + 1, menuOptions.length - 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) => Math.max(index - 1, 0));
            } else if (
              event.key === "Enter" &&
              open &&
              menuOptions[activeIndex]
            ) {
              event.preventDefault();
              selectOption(menuOptions[activeIndex]);
            }
          }}
          className="h-full min-w-0 flex-1 rounded-xl bg-transparent px-3 outline-none placeholder:font-medium placeholder:text-muted-foreground"
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? "Close options" : "Show options"}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) {
              closeMenu();
            } else {
              setQuery("");
              setActiveIndex(0);
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
          className="flex h-full items-center px-3 text-muted-foreground"
        >
          <ChevronDown
            size={16}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {open && (
        <ul
          id={`${componentId}-listbox`}
          role="listbox"
          aria-label={`${ariaLabel} options`}
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-border bg-card p-1.5 text-foreground shadow-lg"
        >
          {menuOptions.map((option, index) => (
            <li
              id={`${componentId}-option-${index}`}
              key={option.value || "reset"}
              role="option"
              aria-selected={value === option.value}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectOption(option)}
              className={`cursor-pointer rounded-lg px-3 py-2.5 text-xs font-semibold ${
                activeIndex === index
                  ? "bg-muted text-foreground"
                  : "text-secondary-foreground hover:bg-muted"
              }`}
            >
              {option.label}
            </li>
          ))}
          {filteredOptions.length === 0 && (
            <li
              role="presentation"
              className="px-3 py-3 text-center text-xs font-medium text-muted-foreground"
            >
              No results found
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
