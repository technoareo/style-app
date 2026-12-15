import { Heart, Plus, Shirt, Sparkles, Sun, UserRound } from "lucide-react";

/**
 * Build 022 (phone-first redesign): four destinations instead of five. "Plan" only ever showed saved looks, so it
 * is now called "Saved", and the empty "Insights" placeholder left the bar until it has something to show.
 * "Add" opens the photo flow; it is the raised centre button on phones.
 */
export const TABS = ["Today", "My wardrobe", "Add", "Saved"] as const;
export type Tab = (typeof TABS)[number];
const ICONS = [Sun, Shirt, Plus, Heart];
const LABELS: Record<Tab, string> = {
  Today: "Today",
  "My wardrobe": "Closet",
  Add: "Add",
  Saved: "Saved",
};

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
  return (
    <aside className="sidebar">
      <a className="brand" href="#">
        <span className="brand-mark">
          <Sparkles size={19} />
        </span>{" "}
        style<span className="brand-light">studio</span>
      </a>
      <nav className="tab-bar" aria-label="Main">
        {TABS.map((x, i) => {
          const Icon = ICONS[i];
          return (
            <button
              key={x}
              className={`nav ${x === "Add" ? "nav-add" : ""} ${tab === x ? "active" : ""}`}
              onClick={() => onTab(x)}
              aria-current={tab === x ? "page" : undefined}
            >
              <span className="nav-icon" aria-hidden="true">
                <Icon size={x === "Add" ? 22 : 20} />
              </span>
              <span>{LABELS[x]}</span>
            </button>
          );
        })}
      </nav>
      <div className="side-bottom">
        <div className="avatar" aria-hidden="true">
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
            <UserRound size={16} />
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
