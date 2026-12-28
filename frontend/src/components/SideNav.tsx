import type { MouseEvent, ReactNode } from "react";

import type { Language } from "../i18n/translations";
import { useCollapsed } from "../lib/useCollapsed";
import { ADMIN_TABS, TABS, type TabId } from "../lib/tabs";

interface SideNavProps {
  language: Language;
  isAdmin: boolean;
  active: TabId;
  onSelect: (tab: TabId) => void;
}

const COPY = {
  en: {
    nav: "Sections",
    collapse: "Collapse",
    expand: "Expand menu",
    tabs: {
      overview: ["Home", "Home"],
      people: ["People in the room", "People"],
      ac: ["Air conditioner", "AC"],
      sensors: ["Sensors and zones", "Sensors"],
      live: ["Sensor live", "Live"],
      learn: ["Learn", "Learn"],
    },
  },
  th: {
    nav: "หัวข้อ",
    collapse: "ย่อเมนู",
    expand: "ขยายเมนู",
    tabs: {
      overview: ["หน้าหลัก", "หน้าหลัก"],
      people: ["จำนวนคนในห้อง", "คนในห้อง"],
      ac: ["เครื่องปรับอากาศ", "แอร์"],
      sensors: ["เซนเซอร์และโซน", "เซนเซอร์"],
      live: ["ข้อมูลเซนเซอร์สด", "ข้อมูลสด"],
      learn: ["เรียนรู้", "เรียนรู้"],
    },
  },
} as const;

// 24 x 24 outline icons, drawn with the text colour so both themes work.
const ICONS: Record<TabId, ReactNode> = {
  overview: (
    <>
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17 14c2.5 0 4.5 2 4.5 4.5" />
    </>
  ),
  ac: <path d="M12 3v18M5 7.5l14 9M5 16.5l14-9" />,
  sensors: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>
  ),
  live: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  learn: (
    <path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5c-.8 0-1.5-.7-1.5-1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5-.7 1.5-1.5z" />
  ),
};

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function SideNav({ language, isAdmin, active, onSelect }: SideNavProps) {
  const copy = COPY[language];
  const [collapsed, toggleCollapsed] = useCollapsed("sidenav");

  const visible = TABS.filter((tab) => isAdmin || !ADMIN_TABS.includes(tab));

  function handleClick(event: MouseEvent<HTMLAnchorElement>, tab: TabId) {
    // Let "open in new tab" and middle clicks use the address.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    event.preventDefault();
    onSelect(tab);
  }

  return (
    <nav
      className={collapsed ? "side-nav is-collapsed" : "side-nav"}
      aria-label={copy.nav}
    >
      <button
        type="button"
        className="side-nav-collapse"
        aria-expanded={!collapsed}
        aria-label={collapsed ? copy.expand : copy.collapse}
        title={collapsed ? copy.expand : copy.collapse}
        onClick={toggleCollapsed}
      >
        <Icon>
          <path d="M15 6l-6 6 6 6" />
        </Icon>
        <span className="side-nav-collapse-text">{copy.collapse}</span>
      </button>

      <ul>
        {visible.map((tab) => {
          const [label, short] = copy.tabs[tab];

          return (
            <li key={tab}>
              <a
                href={`#/${tab}`}
                className="side-nav-link"
                aria-current={active === tab ? "page" : undefined}
                title={collapsed ? label : undefined}
                onClick={(event) => handleClick(event, tab)}
              >
                <Icon>{ICONS[tab]}</Icon>
                <span className="side-nav-label">{label}</span>
                <span className="side-nav-short" aria-hidden="true">
                  {short}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
