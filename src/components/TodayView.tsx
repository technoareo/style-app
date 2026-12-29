import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ArrowLeftRight, Check, Heart, Minus, Plus, Shuffle, Sparkles, ThumbsDown, Shirt } from "lucide-react";
import { feedbackReasonLabels, feedbackReasonSchema, itemFeedbackReasons, type FeedbackDecision, type FeedbackReason } from "../domain/feedback";
import { isGarmentUnavailable, type Garment, type LaundryOutcome } from "../domain/types";
import type { parseSingaporeWeather } from "../server/singaporeWeather";
import { ApiError } from "../data/serverRepository";
import {
  buildLook,
  seasonTemperatureWarning,
  swapChoices,
  type LookResult,
  type StyleContext,
} from "../domain/outfit";
import { hasMemory, memoryExplanations, type WardrobeMemory } from "../domain/memory";
import { GarmentThumb } from "./GarmentThumb";
import { LookRack } from "./LookRack";
import { motion, useMotionValue, useTransform } from "motion/react";
import { swipeAction } from "./swipe";
import { WardrobeCard } from "./WardrobeCard";
type Props = {
  wardrobe: Garment[];
  result: LookResult;
  context: StyleContext;
  rotationCounts: StyleContext["rotationCounts"];
  /** Snapshot of recent feedback used for this screen's recommendations (see page.tsx). */
  memory: WardrobeMemory;
  onContext: Dispatch<SetStateAction<StyleContext>>;
  onSave: () => void;
  onAddPhotos: () => void;
  onSample: () => void;
  onEdit: (g: Garment) => void;
  /** An outfit the person composed with "Swap a piece"; `notice` explains a reset caused by a Closet edit. */
  manual: { active: boolean; notice: string };
  /** Returns false (and changes nothing) if the replacement is no longer an eligible choice. */
  onSwapPiece: (targetId: string, replacementId: string) => boolean;
  onResetManual: () => void;
  /** Explicit Closet change after laundry feedback. Never called by logging feedback itself. */
  onMarkLaundry: (garmentId: string) => Promise<LaundryOutcome>;
  onFeedback: (decision: FeedbackDecision, reason?: FeedbackReason, localDate?: string, reasonItemId?: string) => Promise<void>;
};

const OCCASION_WORD: Record<StyleContext["occasion"], string> = {
  everyday: "Everyday",
  work: "Work",
  evening: "Evening out",
  formal: "Formal event",
};
/** Collision-free: ids may contain any character, so they are encoded, never joined with a separator. */
const signature = (items: Garment[]) => JSON.stringify(items.map((g) => g.id));
const commonFeedbackReasons: readonly FeedbackReason[] = [
  "fit", "temperature", "occasion", "comfort", "laundry", "repeat", "other",
];

function singaporeTime(timestamp: string) {
  return new Date(timestamp).toLocaleTimeString("en-SG", {
    timeZone: "Asia/Singapore", hour: "numeric", minute: "2-digit",
  });
}

/** A plain-language read of the entered temperature. It is user input, not a forecast. */
function feel(temperature: number): string {
  if (temperature <= 5) return "Cold";
  if (temperature <= 13) return "Cool";
  if (temperature <= 20) return "Mild";
  if (temperature <= 27) return "Warm";
  return "Hot";
}

export function TodayView({
  wardrobe,
  result,
  context,
  rotationCounts,
  memory,
  onContext,
  onSave,
  onAddPhotos,
  onSample,
  onEdit,
  manual,
  onSwapPiece,
  onResetManual,
  onMarkLaundry,
  onFeedback,
}: Props) {
  const [rehang, setRehang] = useState(false);
  const [savedLook, setSavedLook] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const submittingFeedback = useRef(false);
  const [responses, setResponses] = useState<Record<string, FeedbackDecision>>({});
  const [feedbackError, setFeedbackError] = useState("");
  const [reasonOpen, setReasonOpen] = useState<"swap" | "skip" | "">("");
  const [moreReasons, setMoreReasons] = useState(false);
  const [piecePrompt, setPiecePrompt] = useState<{ reason: FeedbackReason; signature: string } | null>(null);
  const pieceHeading = useRef<HTMLSpanElement>(null);
  // "Swap a piece": pick one piece, then one of up to two eligible replacements.
  const [swap, setSwap] = useState<{ step: "pick" } | { step: "choose"; targetId: string } | null>(null);
  const [swapStatus, setSwapStatus] = useState("");
  const swapDomId = useId();
  const dragX = useMotionValue(0);
  const tilt = useTransform(dragX, [-220, 0, 220], [-4, 0, 4]);
  const swapTrigger = useRef<HTMLButtonElement>(null);
  const swapHeading = useRef<HTMLParagraphElement>(null);
  const swapStatusRef = useRef<HTMLParagraphElement>(null);
  const swapStep = swap?.step;
  const swapTargetId = swap && "targetId" in swap ? swap.targetId : "";
  useEffect(() => {
    if (swapStep) swapHeading.current?.focus();
  }, [swapStep, swapTargetId]);
  useEffect(() => {
    if (swapStatus) swapStatusRef.current?.focus();
  }, [swapStatus]);
  useEffect(() => {
    if (!manual.active) setSwapStatus("");
  }, [manual.active]);
  // Offered only after laundry feedback for one specific piece was saved. It is
  // keyed by that piece, not by the outfit, so Swap changing the outfit keeps it.
  const [laundryOffer, setLaundryOffer] = useState<{ itemId: string; name: string } | null>(null);
  const [laundryMessage, setLaundryMessage] = useState("");
  // The piece we just marked, so Today can offer a way back to its Closet editor.
  const [laundryDone, setLaundryDone] = useState<string | null>(null);
  const [laundryBusy, setLaundryBusy] = useState(false);
  const laundryInFlight = useRef(false);
  const laundryHeading = useRef<HTMLParagraphElement>(null);
  const laundryStatus = useRef<HTMLParagraphElement>(null);
  const offerItemId = laundryOffer?.itemId;
  useEffect(() => {
    if (offerItemId) laundryHeading.current?.focus();
  }, [offerItemId]);
  useEffect(() => {
    if (laundryMessage) laundryStatus.current?.focus();
  }, [laundryMessage]);
  const openReasons = (decision: "swap" | "skip") => {
    setReasonOpen(decision);
    setMoreReasons(false);
    setPiecePrompt(null);
  };
  const [logDay, setLogDay] = useState<"today" | "yesterday">("today");
  const [weather, setWeather] = useState<ReturnType<typeof parseSingaporeWeather> & {
    receivedAt: number;
    receivedTick: number;
    forecastLifetime: number;
    observationLifetime: number;
    observationStale: boolean;
  }>();
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [liveWeatherEnabled, setLiveWeatherEnabled] = useState(false);
  const [wearFeedbackEnabled, setWearFeedbackEnabled] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const weatherRequest = useRef<AbortController | null>(null);
  useEffect(() => () => weatherRequest.current?.abort(), []);
  useEffect(() => {
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/runtime-config", { cache: "no-store", signal: request.signal });
        if (!response.ok) return;
        const config = await response.json();
        if (!request.signal.aborted) {
          setLiveWeatherEnabled(config.features?.liveWeather === true);
          setWearFeedbackEnabled(config.features?.wearFeedback === true);
        }
      } catch {
        // Manual temperature stays available if runtime configuration is unavailable.
      }
    })();
    return () => request.abort();
  }, []);
  useEffect(() => {
    if (!weather) return;
    let timer: number | undefined;
    const checkFreshness = () => {
      window.clearTimeout(timer);
      // The monotonic clock may pause in sleep. Wall-clock changes can only
      // shorten the lifetime, since the base lifetime comes from server time.
      const elapsed = Math.max(Date.now() - weather.receivedAt, performance.now() - weather.receivedTick);
      const forecastExpires = weather.forecast ? weather.forecastLifetime : Infinity;
      const observationExpires = weather.observationStale ? Infinity : weather.observationLifetime;
      if (elapsed >= Math.min(forecastExpires, observationExpires)) {
        setWeather((current) => current === weather ? {
          ...weather,
          forecast: elapsed >= forecastExpires ? null : weather.forecast,
          forecastEndsAt: elapsed >= forecastExpires ? null : weather.forecastEndsAt,
          observationStale: weather.observationStale || elapsed >= observationExpires,
        } : current);
        return;
      }
      const delay = Math.min(forecastExpires, observationExpires) - elapsed;
      if (Number.isFinite(delay)) timer = window.setTimeout(checkFreshness, Math.ceil(delay));
    };
    checkFreshness();
    document.addEventListener("visibilitychange", checkFreshness);
    window.addEventListener("pageshow", checkFreshness);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkFreshness);
      window.removeEventListener("pageshow", checkFreshness);
    };
  }, [weather]);
  const today = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const currentSignature = signature(result.items);
  const feedbackDate = new Date();
  if (logDay === "yesterday") feedbackDate.setDate(feedbackDate.getDate() - 1);
  const localDate = `${feedbackDate.getFullYear()}-${String(feedbackDate.getMonth() + 1).padStart(2, "0")}-${String(feedbackDate.getDate()).padStart(2, "0")}`;
  const feedbackKey = JSON.stringify([localDate, result.items.map((item) => item.id).sort()]);
  const feedback = responses[feedbackKey];
  const saved = result.complete && savedLook === currentSignature;
  const warning = seasonTemperatureWarning(context);

  // Up to two different combinations to choose from. Pure and local: same
  // function the main look uses, just the next variations.
  const alternatives = useMemo(() => {
    if (!result.complete) return [];
    const seen = new Set([currentSignature]);
    const found: { offset: number; look: LookResult }[] = [];
    for (let offset = 1; offset <= 6 && found.length < 2; offset += 1) {
      const look = buildLook(wardrobe, {
        ...context,
        rotationCounts,
        memory,
        variation: context.variation + offset,
      });
      const key = signature(look.items);
      if (!look.complete || seen.has(key)) continue;
      seen.add(key);
      found.push({ offset, look });
    }
    return found;
  }, [wardrobe, context, rotationCounts, memory, result.complete, currentSignature]);

  // Said only when it is true: the same plan without recent feedback would have
  // shown a different look. The causes named are the baseline pieces or the exact
  // combination that the feedback really demoted.
  const memoryNotes = useMemo(() => {
    // A hand-composed outfit is not shaped by feedback ranking, so it never claims to be.
    if (!result.complete || manual.active || !hasMemory(memory)) return [];
    const baseline = buildLook(wardrobe, { ...context, rotationCounts, memory: undefined });
    if (!baseline.complete || signature(baseline.items) === currentSignature) return [];
    const names = new Map(wardrobe.map((g) => [g.id, g.name]));
    return memoryExplanations(baseline.items.map((g) => g.id), memory, (id) => names.get(id) ?? "That piece");
  }, [wardrobe, context, rotationCounts, memory, manual.active, result.complete, currentSignature]);

  const choose = (offset: number) => {
    setRehang(true);
    onContext({ ...context, variation: context.variation + offset });
  };
  const saveLook = () => {
    if (saved) return;
    onSave();
    setSavedLook(currentSignature);
  };
  // Build 023 swipe: left asks for another combination, right saves the look.
  // Both stay available as buttons, so the gesture is an extra, never the only way.
  const onSwipeEnd = (offsetX: number, velocityX: number) => {
    const action = swipeAction(offsetX, velocityX, result.complete);
    if (action === "next") choose(1);
    if (action === "save") saveLook();
  };
  // The panel belongs to the outfit it was opened on: if that changes (a plan
  // change, a whole-look choice, an invalidation), it closes rather than offer
  // replacements for pieces no longer shown.
  useEffect(() => {
    setSwap(null);
  }, [currentSignature]);
  const swapOffer = swap?.step === "choose"
    ? swapChoices(wardrobe, { ...context, rotationCounts, memory }, result.items, swap.targetId)
    : null;
  const cancelSwap = () => {
    setSwap(null);
    swapTrigger.current?.focus();
  };
  const chooseReplacement = (targetName: string, targetId: string, replacementId: string, replacementName: string) => {
    setSwap(null);
    setSwapStatus(onSwapPiece(targetId, replacementId)
      ? `Swapped ${targetName} for ${replacementName}. This outfit is what Save look and your feedback will use.`
      : `${replacementName} is no longer an eligible choice, so nothing changed.`);
  };
  const respond = async (decision: FeedbackDecision, reason?: FeedbackReason, reasonItemId?: string) => {
    if (submittingFeedback.current || feedback) return;
    submittingFeedback.current = true;
    setFeedbackBusy(true);
    setFeedbackError("");
    try {
      await onFeedback(decision, reason, localDate, reasonItemId);
      // Only saved laundry feedback about one piece offers the Closet change.
      const laundryPiece = decision !== "wore" && reason === "laundry" && reasonItemId
        ? result.items.find((item) => item.id === reasonItemId)
        : undefined;
      if (laundryPiece) {
        setLaundryOffer({ itemId: laundryPiece.id, name: laundryPiece.name });
        setLaundryMessage("");
        setLaundryDone(null);
      }
      setResponses((previous) => ({ ...previous, [feedbackKey]: decision }));
      setReasonOpen("");
      if (decision === "swap" && alternatives.length) choose(alternatives[0].offset);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "wear_feedback_paused") {
        setWearFeedbackEnabled(false);
        setReasonOpen("");
        setFeedbackError(failure.message);
      } else {
        setFeedbackError("That decision was not saved. Please try again.");
      }
    } finally {
      submittingFeedback.current = false;
      setFeedbackBusy(false);
    }
  };
  const offeredPiece = laundryOffer
    ? wardrobe.find((item) => item.id === laundryOffer.itemId)
    : undefined;
  // While our own write is in flight the optimistic update already made the piece
  // unavailable; keep the "ready" markup (buttons disabled) so a stale-state
  // Dismiss never appears or becomes clickable mid-save.
  const offerState = !laundryOffer
    ? undefined
    : laundryBusy ? "ready"
    : !offeredPiece ? "missing" : isGarmentUnavailable(offeredPiece) ? "unavailable" : "ready";
  const markLaundry = async () => {
    if (!laundryOffer || laundryInFlight.current) return;
    laundryInFlight.current = true;
    setLaundryBusy(true);
    const { itemId, name } = laundryOffer;
    let message: string;
    let done: string | null = null;
    try {
      const outcome = await onMarkLaundry(itemId);
      if (outcome === "marked") done = itemId;
      message = outcome === "marked"
        ? `${name} is marked as laundry and saved. It stays out of outfits and shows as Unavailable in Closet until you make it available again.`
        : outcome === "missing"
          ? `${name} is no longer in your Closet, so nothing changed.`
          : `${name} was already unavailable, so nothing changed.`;
    } catch {
      message = `Marking ${name} as laundry was not saved. If a Retry save notice is shown, use it to try again.`;
    } finally {
      laundryInFlight.current = false;
      setLaundryBusy(false);
    }
    setLaundryOffer(null);
    setLaundryDone(done);
    setLaundryMessage(message);
  };
  const dismissLaundry = () => {
    setLaundryOffer(null);
    setLaundryDone(null);
    setLaundryMessage("Closet left unchanged.");
  };
  const doneGarment = laundryDone ? wardrobe.find((item) => item.id === laundryDone) : undefined;
  const pendingPieceReason = piecePrompt?.signature === currentSignature ? piecePrompt.reason : undefined;
  useEffect(() => {
    if (pendingPieceReason) pieceHeading.current?.focus();
  }, [pendingPieceReason]);
  const chooseReason = (decision: "swap" | "skip", reason: FeedbackReason) => {
    if (itemFeedbackReasons.includes(reason)) {
      setPiecePrompt({ reason, signature: currentSignature });
    } else void respond(decision, reason);
  };
  const setTemperature = (value: number) => {
    weatherRequest.current?.abort();
    setWeather(undefined);
    setWeatherError("");
    onContext((previous) => ({ ...previous, temperature: Math.max(-10, Math.min(45, value)) }));
  };
  const loadWeather = async () => {
    if (weatherRequest.current) return;
    const request = new AbortController();
    weatherRequest.current = request;
    setWeatherBusy(true);
    setWeatherError("");
    try {
      const response = await fetch("/api/weather/singapore", { cache: "no-store", signal: request.signal });
      if (!response.ok) throw new Error("Weather unavailable");
      const current: ReturnType<typeof parseSingaporeWeather> & { servedAt: number } = await response.json();
      if (request.signal.aborted) return;
      const remaining = Date.parse(current.forecastEndsAt ?? "") - current.servedAt;
      const usable = Number.isFinite(remaining) && remaining > 0 && remaining <= 2 * 60 * 60_000;
      const observationLifetime = Date.parse(current.observedAt) + 60 * 60_000 - current.servedAt;
      setWeather({
        ...current,
        forecast: usable ? current.forecast : null,
        forecastEndsAt: usable ? current.forecastEndsAt : null,
        receivedAt: Date.now(),
        receivedTick: performance.now(),
        forecastLifetime: usable ? remaining : 0,
        observationLifetime,
        observationStale: !Number.isFinite(observationLifetime) || observationLifetime <= 0,
      });
      onContext((previous) => ({ ...previous, temperature: current.temperature }));
    } catch {
      if (!request.signal.aborted) {
        setWeather(undefined);
        setWeatherError("Live weather is unavailable. Using the temperature shown below.");
      }
    } finally {
      weatherRequest.current = null;
      setWeatherBusy(false);
    }
  };

  return (
    <>
      <header className="today-head">
        <h1>{today}</h1>
        <p className="today-sub">
          <span className="chip">
            {feel(context.temperature)}, {context.temperature}°C
          </span>
          <span className="chip">{OCCASION_WORD[context.occasion]}</span>
          <button
            type="button"
            className="text-link"
            onClick={() => {
              const target = document.getElementById("style-occasion");
              target?.scrollIntoView({ block: "center" });
              target?.focus();
            }}
          >
            Change plan
          </button>
        </p>
      </header>

      <section className="today-grid">
        <div className="today-look" aria-labelledby="look-name">
          <h2 id="look-name" className="look-name">
            {result.complete ? result.message : "Let’s build your first look"}
          </h2>
          {(!result.complete || result.suitability === "mismatch") && (
            <p className="look-description">
              {!result.complete
                ? result.message
                : "The closest combination from your wardrobe. It is not confirmed for this plan."}
            </p>
          )}

          {result.items.length > 0 ? (
            <motion.div
              className="look-swipe"
              style={{ x: dragX, rotate: tilt, touchAction: "pan-y" }}
              drag={result.complete ? "x" : false}
              dragDirectionLock
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.6}
              onDragEnd={(_, info) => onSwipeEnd(info.offset.x, info.velocity.x)}
            >
              <LookRack items={result.items} rehang={rehang} onOpen={onEdit} />
            </motion.div>
          ) : (
            <div className="rack rack-empty">
              <div className="rack-empty-art" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}

          {result.complete && result.items.length > 0 && (
            <p className="swipe-hint" aria-hidden="true">Swipe left for a new look, right to save</p>
          )}
          <div className="look-actions">
            <button
              className="outline-button"
              disabled={!result.complete}
              onClick={() => choose(1)}
            >
              <Shuffle size={16} /> Another combination
            </button>
            {result.complete && (
              <button
                className={`save-button ${saved ? "is-saved" : ""}`}
                aria-live="polite"
                onClick={saveLook}
              >
                {saved ? <Check size={16} /> : <Heart size={16} />}
                {saved ? "Saved to Plan" : "Save look"}
              </button>
            )}
          </div>
          {result.complete && result.items.length > 0 && (
            <div className="swap-area">
              <div className="swap-actions">
                <button ref={swapTrigger} type="button" className="outline-button" aria-expanded={!!swap}
                  aria-controls="swap-panel" onClick={() => (swap ? cancelSwap() : setSwap({ step: "pick" }))}>
                  <ArrowLeftRight size={16} /> Swap a piece
                </button>
                {manual.active && (
                  <button type="button" className="text-link" onClick={onResetManual}>Back to the suggested look</button>
                )}
              </div>
              {swap && (
                <div id="swap-panel" className="swap-panel" role="group" aria-labelledby="swap-title"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      cancelSwap();
                    }
                  }}>
                  {swap.step === "pick" ? (
                    <>
                      <p id="swap-title" ref={swapHeading} tabIndex={-1}>Which piece would you like to swap?</p>
                      <ul>
                        {result.items.map((item) => (
                          <li key={item.id}>
                            <button type="button" onClick={() => setSwap({ step: "choose", targetId: item.id })}>
                              <b>{item.name}</b>
                              <span>{item.category}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div><button type="button" className="text-link" onClick={cancelSwap}>Cancel</button></div>
                    </>
                  ) : swapOffer ? (
                    <>
                      <p id="swap-title" ref={swapHeading} tabIndex={-1}>Swap {swapOffer.target.name} for</p>
                      {swapOffer.choices.length ? (
                        <ul>
                          {swapOffer.choices.map(({ garment, note, mismatch }, index) => (
                            <li key={garment.id} className={mismatch ? "swap-mismatch" : undefined}>
                              {/* The note is the button's description, not part of its name, and its id is generated (item ids may contain spaces). */}
                              <button type="button" aria-describedby={`${swapDomId}-note-${index}`}
                                onClick={() => chooseReplacement(swapOffer.target.name, swapOffer.target.id, garment.id, garment.name)}>
                                <span className={`alt-thumb fabric-${garment.category.toLowerCase().replace(/[^a-z]+/g, "-")}`} aria-hidden="true">
                                  <GarmentThumb garment={garment} />
                                </span>
                                <span className="swap-text">
                                  <b>{garment.name}</b>
                                  <span>{garment.category}{garment.color ? ` · ${garment.color}` : ""}</span>
                                  {mismatch && <span className="swap-flag">Not confirmed for this plan</span>}
                                </span>
                              </button>
                              <p id={`${swapDomId}-note-${index}`} className="swap-note">{note}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p role="status" className="swap-empty">{swapOffer.empty}</p>
                      )}
                      <div>
                        <button type="button" className="text-link" onClick={() => setSwap({ step: "pick" })}>Choose another piece</button>
                        <button type="button" className="text-link" onClick={cancelSwap}>Cancel</button>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )}
          <p className="swap-status" role="status" tabIndex={-1} ref={swapStatusRef}>{swapStatus || manual.notice}</p>
          {result.complete && wearFeedbackEnabled && <div className="daily-feedback" aria-label="Tell us about this look">
            <p>{feedback === "wore" ? "Added to your rotation." : feedback === "swap" ? "Swapped—and we saved why." : feedback === "skip" ? "Noted for next time." : "What did you decide?"}</p>
            <div className="feedback-day" role="group" aria-label="Day worn">
              <button type="button" aria-pressed={logDay === "today"} onClick={() => setLogDay("today")}>Today</button>
              <button type="button" aria-pressed={logDay === "yesterday"} onClick={() => setLogDay("yesterday")}>Yesterday</button>
            </div>
            <div>
              <button disabled={feedbackBusy || !!feedback} className="feedback-button positive" onClick={() => void respond("wore")}><Shirt size={16}/> I wore this</button>
              <button disabled={feedbackBusy || !!feedback} className="feedback-button" onClick={() => openReasons("swap")}><Shuffle size={16}/> Swap it</button>
              <button disabled={feedbackBusy || !!feedback} className="feedback-button" onClick={() => openReasons("skip")}><ThumbsDown size={16}/> Not today</button>
            </div>
            {reasonOpen && pendingPieceReason && <div className="feedback-reasons" role="group" aria-label="Which piece?">
              <span ref={pieceHeading} tabIndex={-1}>Which piece? Optional</span>
              {result.items.map((item) => <button type="button" key={item.id} disabled={feedbackBusy}
                onClick={() => void respond(reasonOpen, pendingPieceReason, item.id)}>{item.name}</button>)}
              <button type="button" disabled={feedbackBusy} onClick={() => void respond(reasonOpen, pendingPieceReason)}>Whole outfit</button>
              <button type="button" disabled={feedbackBusy} onClick={() => setPiecePrompt(null)}>Change reason</button>
            </div>}
            {reasonOpen && !pendingPieceReason && <div className="feedback-reasons" role="group" aria-label="Why did you choose that?">
              <span>What felt off?</span>
              {commonFeedbackReasons.map((reason) => (
                <button key={reason} disabled={feedbackBusy} onClick={() => chooseReason(reasonOpen, reason)}>
                  {feedbackReasonLabels[reason]}
                </button>
              ))}
              <button type="button" aria-expanded={moreReasons} aria-controls="additional-feedback-reasons"
                disabled={feedbackBusy} onClick={() => setMoreReasons(!moreReasons)}>
                {moreReasons ? "Fewer reasons" : "More reasons"}
              </button>
              <div id="additional-feedback-reasons" className="additional-feedback-reasons" hidden={!moreReasons}>
                {feedbackReasonSchema.options.filter((reason) => !commonFeedbackReasons.includes(reason)).map((reason) => (
                  <button type="button" key={reason} disabled={feedbackBusy} onClick={() => chooseReason(reasonOpen, reason)}>
                    {feedbackReasonLabels[reason]}
                  </button>
                ))}
              </div>
            </div>}
          </div>}
          {laundryOffer && <div className="laundry-offer" role="group" aria-labelledby="laundry-offer-title">
            <p id="laundry-offer-title" ref={laundryHeading} tabIndex={-1}>
              Your feedback about {laundryOffer.name} is saved. Your Closet hasn’t changed.
            </p>
            {offerState === "ready" ? (
              <>
                <p id="laundry-offer-hint">Keep it out of outfits until it’s clean?</p>
                <div>
                  <button type="button" className="outline-button" disabled={laundryBusy}
                    aria-describedby="laundry-offer-title laundry-offer-hint"
                    onClick={() => void markLaundry()}>
                    {laundryBusy ? "Saving…" : "Mark as laundry"}
                  </button>
                  <button type="button" className="text-link" disabled={laundryBusy} onClick={dismissLaundry}>
                    Not now
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>{offerState === "missing"
                  ? "This piece is no longer in your Closet."
                  : "This piece is already unavailable in your Closet."}</p>
                <div>
                  <button type="button" className="text-link" onClick={dismissLaundry}>Dismiss</button>
                </div>
              </>
            )}
          </div>}
          <p className="laundry-status" role="status" tabIndex={-1} ref={laundryStatus}>{laundryMessage}</p>
          {doneGarment && isGarmentUnavailable(doneGarment) && (
            <button type="button" className="text-link laundry-return" onClick={() => onEdit(doneGarment)}>
              Open {doneGarment.name} to make it available again
            </button>
          )}
          {feedbackError && <p className="feedback-error" role="alert">{feedbackError}</p>}

          {!result.complete && (
            <div className="onboarding">
              <p>Eligible pieces still needed for this outfit</p>
              <ul>{result.missingPieces?.map((piece) => <li key={piece}>{piece}</li>)}</ul>
              <button className="primary" onClick={onAddPhotos}>
                {wardrobe.length ? "Add clothes" : "Upload my first photo"}
              </button>
              {!wardrobe.length && <button className="text-link" onClick={onSample}>
                Explore a clearly labeled sample wardrobe
              </button>}
            </div>
          )}
        </div>

        <div className="today-side" role="group" aria-label="Plan for today">
          {alternatives.length > 0 && (
            <div className="alternatives">
              <h2>Other ways to wear it</h2>
              <ul>
                {alternatives.map(({ offset, look }) => (
                  <li key={offset}>
                    <button
                      type="button"
                      onClick={() => choose(offset)}
                      aria-label={`Wear instead: ${look.items.map((g) => g.name).join(", ")}`}
                    >
                      <span className="alt-thumbs" aria-hidden="true">
                        {look.items.map((g) => (
                          <span key={g.id} className={`alt-thumb fabric-${g.category.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                            <GarmentThumb garment={g} />
                          </span>
                        ))}
                      </span>
                      <span className="alt-names">
                        {look.items.map((g) => g.name).join(" · ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <fieldset className="context">
            <legend>What are we dressing for?</legend>
            <label htmlFor="style-occasion">
              Occasion
              <select
                id="style-occasion"
                aria-label="Occasion"
                value={context.occasion}
                onChange={(e) => {
                  setRehang(true);
                  onContext({
                    ...context,
                    occasion: e.target.value as StyleContext["occasion"],
                    variation: 0,
                  });
                }}
              >
                <option value="everyday">Everyday</option>
                <option value="work">Work</option>
                <option value="evening">Evening out</option>
                <option value="formal">Formal event</option>
              </select>
            </label>
            <label htmlFor="style-season">
              Season
              <select
                id="style-season"
                aria-label="Season"
                value={context.season ?? "any"}
                onChange={(e) => {
                  setRehang(true);
                  onContext({
                    ...context,
                    season: e.target.value as NonNullable<StyleContext["season"]>,
                    variation: 0,
                  });
                }}
              >
                <option value="any">Any season</option>
                <option value="spring">Spring</option>
                <option value="summer">Summer</option>
                <option value="autumn">Autumn</option>
                <option value="winter">Winter</option>
              </select>
            </label>
            <div className="temperature">
              <label htmlFor="style-temperature">
                Temperature · °C
                <input
                  id="style-temperature"
                  type="number"
                  inputMode="numeric"
                  min="-10"
                  max="45"
                  value={context.temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className="step"
                aria-label="One degree colder"
                onClick={() => setTemperature(context.temperature - 1)}
              >
                <Minus size={16} />
              </button>
              <button
                type="button"
                className="step"
                aria-label="One degree warmer"
                onClick={() => setTemperature(context.temperature + 1)}
              >
                <Plus size={16} />
              </button>
            </div>
            <label className="context-ac">
              <input type="checkbox" checked={!!context.indoorAc}
                onChange={(event) => onContext({ ...context, indoorAc: event.target.checked })} />
              Indoors with air-conditioning
            </label>
            {liveWeatherEnabled && <button type="button" className="outline-button" disabled={weatherBusy}
              onClick={() => void loadWeather()}>
              {weatherBusy ? "Checking weather…" : "Use central Singapore weather"}
            </button>}
            {weatherError && <p role="status">{weatherError}</p>}
            {weather && <div className="context-hint" role="status">
              <p>{weather.temperature}°C at Scotts Road, observed at {singaporeTime(weather.observedAt)} SGT
                {weather.forecast && weather.forecastEndsAt && <> · City 2-hour outlook: {weather.forecast} until {singaporeTime(weather.forecastEndsAt)} SGT</>}
              </p>
              {weather.observationStale && <p>Temperature reading is over an hour old. Refresh or enter a temperature.</p>}
              <p>Air Temperature across Singapore and 2-hour Weather Forecast from NEA via data.gov.sg,
                accessed {new Date(weather.accessedAt).toLocaleDateString("en-SG", { timeZone: "Asia/Singapore" })}.
                {" "}<a href="https://data.gov.sg/open-data-licence">Singapore Open Data Licence</a>.
              </p>
            </div>}
          </fieldset>

          {warning && (
            <p className="styling-warning" role="status">
              {warning}
            </p>
          )}

          {memoryNotes.length > 0 && (
            <div className="styling-note memory-note">
              <Sparkles size={16} aria-hidden="true" />
              <div>
                <b>Shaped by your recent feedback</b>
                {memoryNotes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            </div>
          )}

          {!!result.items.length && (
            <div className="styling-note">
              <Sparkles size={16} aria-hidden="true" />
              <div>
                <b>Why this combination</b>
                {result.notes.map((note) => (
                  <p key={note}>{note}</p>
                ))}
              </div>
            </div>
          )}

        </div>
      </section>

      <section className="closet-strip" aria-labelledby="strip-title">
        <div className="section-heading">
          <h2 id="strip-title">
            In your wardrobe <span className="count">{wardrobe.length}</span>
          </h2>
          <button className="outline-button" onClick={onAddPhotos}>
            <Plus size={16} />
            Add my clothes
          </button>
        </div>
        <div className="wardrobe-grid">
          {wardrobe.slice(0, 4).map((g) => (
            <WardrobeCard key={g.id} garment={g} onEdit={onEdit} />
          ))}
        </div>
      </section>
    </>
  );
}
