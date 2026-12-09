import { useEffect, useRef, useState } from "react";

import type { ReactNode } from "react";

interface EditableNameProps {
  value: string;

  // Names the pencil button and the input, for screen readers.
  label: string;

  // Shown when saving fails.
  failed: string;

  onSave: (name: string) => Promise<void>;

  // Sensors: an empty name goes back to the sensor id. Zones need a name.
  allowBlank?: boolean;

  // What to show instead of the plain name (for example a translated zone name).
  children?: ReactNode;
}

// A name with a pencil button next to it. Click the pencil, type, Enter or click away to save, Escape to cancel.
export function EditableName({
  value,
  label,
  failed,
  onSave,
  allowBlank = false,
  children,
}: EditableNameProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  function start() {
    finished.current = false;
    setDraft(value);
    setError(null);
    setEditing(true);
  }

  async function finish(save: boolean) {
    // Enter and the blur it causes must not save twice.
    if (finished.current) {
      return;
    }

    finished.current = true;
    setEditing(false);

    const name = draft.trim();

    if (!save || name === value || (name === "" && !allowBlank)) {
      return;
    }

    try {
      await onSave(name);
    } catch {
      setError(failed);
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        className="editable-name-input"
        value={draft}
        maxLength={60}
        aria-label={label}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void finish(true);
          } else if (event.key === "Escape") {
            void finish(false);
          }
        }}
      />
    );
  }

  return (
    <span className="editable-name">
      <span className="editable-name-text">{children ?? value}</span>

      <button
        type="button"
        className="pencil-button"
        aria-label={label}
        title={label}
        onClick={start}
      >
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
        </svg>
      </button>

      {error !== null && (
        <span className="editable-name-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
