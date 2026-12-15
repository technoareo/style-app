import {
  Briefcase,
  ChevronRight,
  Coffee,
  Heart,
  Minus,
  Moon,
  Plus,
  Shuffle,
  Sparkles,
} from "lucide-react";
import type { Garment } from "../domain/types";
import {
  seasonTemperatureWarning,
  type LookResult,
  type StyleContext,
} from "../domain/outfit";
import { GarmentThumb } from "./GarmentThumb";
import { WardrobeCard } from "./WardrobeCard";

/**
 * Build 022 (phone-first redesign). One column, read top to bottom with a thumb:
 * 1. a short greeting (or, for an empty closet, one welcome card with a single next step),
 * 2. "What are we dressing for?": occasion as one-tap chips, season and temperature beneath,
 * 3. the suggested look with its two actions together at the bottom of the card,
 * 4. a swipeable preview of the closet.
 */
const OCCASIONS: {
  value: StyleContext["occasion"];
  label: string;
  Icon: typeof Coffee;
}[] = [
  { value: "everyday", label: "Everyday", Icon: Coffee },
  { value: "work", label: "Work", Icon: Briefcase },
  { value: "evening", label: "Evening", Icon: Moon },
  { value: "formal", label: "Formal", Icon: Sparkles },
];

const clampTemperature = (value: number) => Math.max(-10, Math.min(45, value));

type Props = {
  wardrobe: Garment[];
  result: LookResult;
  context: StyleContext;
  onContext: (context: StyleContext) => void;
  onSave: () => void;
  onAddPhotos: () => void;
  onSample: () => void;
  onEdit: (g: Garment) => void;
  onOpenCloset?: () => void;
  firstName?: string;
};

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function TodayView({
  wardrobe,
  result,
  context,
  onContext,
  onSave,
  onAddPhotos,
  onSample,
  onEdit,
  onOpenCloset,
  firstName,
}: Props) {
  const empty = !wardrobe.length;
  const warning = seasonTemperatureWarning(context);
  return (
    <>
      {empty ? (
        <section className="welcome-card">
          <div className="eyebrow">LESS DECIDING. MORE YOU.</div>
          <h1>
            Get dressed.
            <br />
            <em>Feel like you.</em>
          </h1>
          <p>
            Add a photo of each piece you own and get a fresh look from your
            own clothes every day.
          </p>
          <ol className="welcome-steps">
            <li>Photograph one clothing item.</li>
            <li>Check the details we suggest.</li>
            <li>Pick today&rsquo;s plan and get a look.</li>
          </ol>
          <button className="primary" onClick={onAddPhotos}>
            <Plus size={18} /> Add my clothes
          </button>
        </section>
      ) : (
        <section className="today-greeting">
          <span className="eyebrow">LESS DECIDING. MORE YOU.</span>
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h1>
        </section>
      )}

      <section className="plan-card" aria-labelledby="plan-title">
        <h2 id="plan-title">What are we dressing for?</h2>
        <div
          className="chip-row occasion-chips"
          role="radiogroup"
          aria-label="Occasion"
        >
          {OCCASIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={context.occasion === value}
              className={`chip ${context.occasion === value ? "active" : ""}`}
              onClick={() =>
                onContext({ ...context, occasion: value, variation: 0 })
              }
            >
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <div className="plan-extras">
          <label htmlFor="style-season" className="plan-field">
            Season
            <select
              id="style-season"
              aria-label="Season"
              value={context.season ?? "any"}
              onChange={(e) =>
                onContext({
                  ...context,
                  season: e.target.value as NonNullable<StyleContext["season"]>,
                  variation: 0,
                })
              }
            >
              <option value="any">Any season</option>
              <option value="spring">Spring</option>
              <option value="summer">Summer</option>
              <option value="autumn">Autumn</option>
              <option value="winter">Winter</option>
            </select>
          </label>
          <div className="plan-field">
            <label htmlFor="style-temperature">Temperature · °C</label>
            <div className="stepper">
              <button
                type="button"
                aria-label="1 degree cooler"
                onClick={() =>
                  onContext({
                    ...context,
                    temperature: clampTemperature(context.temperature - 1),
                  })
                }
              >
                <Minus size={16} />
              </button>
              <input
                id="style-temperature"
                type="number"
                inputMode="numeric"
                min="-10"
                max="45"
                value={context.temperature}
                onChange={(e) =>
                  onContext({
                    ...context,
                    temperature: clampTemperature(Number(e.target.value)),
                  })
                }
              />
              <button
                type="button"
                aria-label="1 degree warmer"
                onClick={() =>
                  onContext({
                    ...context,
                    temperature: clampTemperature(context.temperature + 1),
                  })
                }
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        </div>
        {warning && (
          <p className="styling-warning" role="status">
            {warning}
          </p>
        )}
      </section>

      <section className="outfit-panel" aria-live="polite">
        <div className="outfit-top">
          <div>
            <div className="look-name">
              {result.complete ? result.message : "Let’s build your first look"}
            </div>
            <p className="look-description">
              {!result.complete
                ? result.message
                : result.suitability === "mismatch"
                  ? "The closest combination from your wardrobe. It is not confirmed for this plan."
                  : "A combination from your wardrobe, ready to make your own."}
            </p>
          </div>
        </div>
        {!!result.items.length && (
          <>
            <div className="look-items">
              {result.items.map((g) => (
                <button
                  className="look-item look-item-button"
                  key={g.id}
                  onClick={() => onEdit(g)}
                >
                  <div className="item-visual">
                    <GarmentThumb garment={g} />
                  </div>
                  <div className="item-info">
                    <small>{g.category.toUpperCase()}</small>
                    <b>{g.name}</b>
                    <span>{g.color || "Color unconfirmed"}</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="styling-note">
              <Sparkles size={16} aria-hidden="true" />
              <div>
                <b>Why this combination</b>
                {result.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            </div>
          </>
        )}
        {(result.complete || !empty) && (
          <div className="look-actions">
            <button
              className="outline-button"
              disabled={!result.complete}
              onClick={() =>
                onContext({ ...context, variation: context.variation + 1 })
              }
            >
              <Shuffle size={16} /> Another combination
            </button>
            {result.complete && (
              <button className="save-button primary" onClick={onSave}>
                <Heart size={16} />
                Save look
              </button>
            )}
          </div>
        )}
        {empty && (
          <div className="onboarding">
            <p>Start with a top, a bottom and shoes—or a dress and shoes.</p>
            <button className="text-link" onClick={onSample}>
              Explore a clearly labeled sample wardrobe
            </button>
          </div>
        )}
      </section>

      {!empty && (
        <>
          <div className="section-heading wardrobe-head">
            <h2>
              In your wardrobe <span className="count">{wardrobe.length}</span>
            </h2>
            {onOpenCloset && (
              <button className="text-link see-all" onClick={onOpenCloset}>
                See all <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="wardrobe-grid closet-strip">
            {wardrobe.slice(0, 8).map((g) => (
              <WardrobeCard key={g.id} garment={g} onEdit={onEdit} />
            ))}
          </div>
          <button className="outline-button add-more" onClick={onAddPhotos}>
            <Plus size={16} />
            Add my clothes
          </button>
        </>
      )}
    </>
  );
}
