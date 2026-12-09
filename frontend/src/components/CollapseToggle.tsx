import type { Language } from "../i18n/translations";

const COPY = {
  en: { collapse: "Collapse", expand: "Expand" },
  th: { collapse: "ย่อ", expand: "ขยาย" },
} as const;

interface CollapseToggleProps {
  language: Language;
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  // id of the element this button shows or hides
  controls: string;
}

export function CollapseToggle({
  language,
  title,
  collapsed,
  onToggle,
  controls,
}: CollapseToggleProps) {
  const copy = COPY[language];

  return (
    <button
      type="button"
      className="collapse-toggle"
      aria-expanded={!collapsed}
      aria-controls={controls}
      aria-label={`${collapsed ? copy.expand : copy.collapse}: ${title}`}
      onClick={onToggle}
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );
}
