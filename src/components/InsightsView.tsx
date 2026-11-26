import { CalendarCheck, RefreshCw, Shirt, Sparkles } from "lucide-react";
import type { Garment } from "../domain/types";
import type { StyleInsights } from "../domain/feedback";

export function InsightsView({ insights, wardrobe, loading, error }: {
  insights: StyleInsights; wardrobe: Garment[]; loading: boolean; error: string;
}) {
  const rotation = wardrobe
    .map((item) => ({
      item,
      wears: Object.hasOwn(insights.wornItemIds, item.id) ? insights.wornItemIds[item.id] : 0,
    }));
  const worn = rotation.filter(({ wears }) => wears > 0);
  const mostWorn = worn.sort((a, b) => b.wears - a.wears).slice(0, 5);
  const unworn = rotation
    .filter(({ item, wears }) => wears === 0 && item.available !== false && item.status !== "archived" && item.status !== "laundry")
    .map(({ item }) => item).slice(0, 5);
  return <section className="insights-view" aria-labelledby="insights-title">
    <header className="today-head"><p className="eyebrow">YOUR STYLE RHYTHM</p><h1 id="insights-title">Wardrobe insights</h1><p className="look-description">Private signals from the choices you record—not guesses about you.</p></header>
    {loading ? <p role="status">Reading your style history…</p> : error ? <p role="alert">{error}</p> : <>
      <div className="insight-stats">
        <article><CalendarCheck/><strong>{insights.outfitsWorn}</strong><span>outfits worn</span></article>
        <article><RefreshCw/><strong>{insights.swaps}</strong><span>looks swapped</span></article>
        <article><Sparkles/><strong>{insights.totalDecisions}</strong><span>style decisions</span></article>
        <article><Shirt/><strong>{worn.length}</strong><span>items in rotation</span></article>
      </div>
      {insights.totalDecisions > 0 && <p>Based on your latest {insights.totalDecisions} recorded {insights.totalDecisions === 1 ? "decision" : "decisions"}.</p>}
      {!insights.totalDecisions ? <div className="insight-empty"><h2>Your history starts today</h2><p>Open Today and tell us whether you wore, swapped, or skipped a look. This page becomes useful without selling or sharing your data.</p></div> : <div className="insight-columns">
        <article><h2>Most in rotation</h2>{mostWorn.length ? <ol>{mostWorn.map(({ item, wears }) => <li key={item.id}><span>{item.name}</span><strong>{wears} {wears === 1 ? "wear" : "wears"}</strong></li>)}</ol> : <p>No worn items recorded yet.</p>}</article>
        <article><h2>Ready for a comeback</h2>{unworn.length ? <ul>{unworn.map((item) => <li key={item.id}>{item.name}</li>)}</ul> : <p>Everything available has entered your rotation.</p>}</article>
      </div>}
    </>}
  </section>;
}
