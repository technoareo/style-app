import { BarChart3, CalendarDays, LogOut, Plus, Shirt, Sun } from "lucide-react";
import type { CSSProperties } from "react";

export const TABS = ["Today", "My wardrobe", "Add", "Plan", "Insights"] as const;
export type Tab = (typeof TABS)[number];
const ICONS = [Sun, Shirt, Plus, CalendarDays, BarChart3];
const LABELS: Record<Tab, string> = {
  Today: "Today",
  "My wardrobe": "Closet",
  Add: "Add",
  Plan: "Plan",
  Insights: "Insights",
};

export function HangerMark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 7.2a2.2 2.2 0 1 0-2.2-2.2" />
      <path d="M12 7.2v2L3.4 15.6a1.6 1.6 0 0 0 1 2.9h15.2a1.6 1.6 0 0 0 1-2.9L12 9.2" />
    </svg>
  );
}

type Props = {
  tab: Tab;
  onTab: (t: Tab) => void;
  profileId: string;
  profileName: string;
  onSignIn: () => void;
  onSignOut: () => void;
};

export function Sidebar({
  tab,
  onTab,
  profileId,
  profileName,
  onSignIn,
}: Props) {
  const activeIndex = TABS.indexOf(tab);
  return (
    <aside
      className="sidebar"
      aria-label="Main navigation"
      style={{ "--tab-index": activeIndex } as CSSProperties}
    >
      <span className="nav-indicator" aria-hidden="true" />
      <a className="brand" href="#">
        <span className="brand-mark">
          <HangerMark />
        </span>
        <span className="brand-word">
          Style<span className="brand-light"> Studio</span>
        </span>
      </a>
      {TABS.map((x, i) => {
        const Icon = ICONS[i];
        return (
          <button
            key={x}
            className={`nav ${x === "Add" ? "nav-add" : ""} ${tab === x ? "active" : ""}`}
            onClick={() => onTab(x)}
            aria-label={LABELS[x]}
            aria-current={tab === x ? "page" : undefined}
          >
            <Icon size={18} /> <span>{LABELS[x]}</span>
          </button>
        );
      })}
      <div className="side-bottom">
        <div className="avatar">
          {(profileName || "My wardrobe")[0].toUpperCase()}
        </div>
        <div className="user-meta">
          <b>{profileId ? profileName || profileId : "Guest space"}</b>
          <span>Private account</span>
        </div>
        {profileId ? (
          <button
            className="icon-button"
            onClick={onSignIn}
            aria-label="Your account"
          >
            <LogOut size={16} />
          </button>
        ) : (
          <button className="text-link" onClick={onSignIn}>
            Sign in
          </button>
        )}
      </div>
    </aside>
  );
}
