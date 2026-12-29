"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, UserRound } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { ItemEditor } from "../components/ItemEditor";
import { AccountDialog } from "../components/AccountDialog";
import { AuthScreen } from "../components/AuthScreen";
import { authClient } from "../services/authClient";
import { SavedView } from "../components/SavedView";
import { HangerMark, Sidebar, type Tab } from "../components/Sidebar";
import { TodayView } from "../components/TodayView";
import { WardrobeView } from "../components/WardrobeView";
import { LaunchInfoLinks } from "../components/LaunchInfoLinks";
import { UploadDialog } from "../components/UploadDialog";
import { AnalysisBanner } from "../components/AnalysisBanner";
import { BackupLookReview } from "../components/BackupLookReview";
import { useAnalysisJobs } from "../hooks/useAnalysisJobs";
import { buildLook, manualLook, swapChoices, swapIds, type StyleContext } from "../domain/outfit";
import { deriveWardrobeMemory } from "../domain/memory";
import type { Garment } from "../domain/types";
import { useStyleStore } from "../hooks/useStyleStore";
import { useStyleFeedback } from "../hooks/useStyleFeedback";
import { InsightsView } from "../components/InsightsView";
export default function Home() {
  const { data: session, isPending, error } = authClient.useSession();
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    if (!isPending) setBooted(true);
  }, [isPending]);
  if (isPending && !booted)
    return (
      <main className="loading-screen" role="status">
        Opening Style Studio…
      </main>
    );
  if (error)
    return (
      <main className="loading-screen">
        <p>Style Studio is temporarily unavailable.</p>
        <button onClick={() => window.location.reload()}>Try again</button>
      </main>
    );
  if (!session) return <AuthScreen />;
  return <WardrobeApp key={session.user.id} user={session.user} />;
}
function WardrobeApp({
  user,
}: {
  user: { id: string; name: string; email: string };
}) {
  const store = useStyleStore(user);
  const styleFeedback = useStyleFeedback(user.id);
  const [tab, setTab] = useState<Tab>("Today");
  const [profileOpen, setProfileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<Garment | null>(null);
  const analysisJobs = useAnalysisJobs(uploadOpen, user.id);
  const [context, setContext] = useState<StyleContext>({
    occasion: "everyday",
    season: "any",
    temperature: 25,
    variation: 0,
  });
  useEffect(() => {
    const date = new Date();
    const day = Math.floor(
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
    );
    setContext((current) => ({ ...current, variation: day }));
  }, []);
  // Warn before a reload/close silently discards a save that is still
  // pending or has failed, mirroring the explicit sign-out guard below.
  useEffect(() => {
    if (!store.hasUnsavedChanges) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [store.hasUnsavedChanges]);
  // Recommendations use a snapshot of the private style history, not the live
  // value: saving feedback refreshes Insights, and the look, alternatives and
  // chosen swap must not move under someone mid-interaction. The snapshot is
  // retaken only at a clear boundary: first load of the history, a new plan
  // (occasion, season, temperature, air-conditioning), or returning to Today.
  // (Reloading starts a new visit and loads the saved history again.)
  const insightsRef = useRef(styleFeedback.insights);
  insightsRef.current = styleFeedback.insights;
  const [todayVisit, setTodayVisit] = useState(0);
  const history = useMemo(
    () => ({
      rotationCounts: insightsRef.current.wornItemIds,
      memory: deriveWardrobeMemory(
        insightsRef.current.recent,
        { occasion: context.occasion, temperature: context.temperature, indoorAc: context.indoorAc },
        Date.now(),
      ),
    }),
    // The refs are read on purpose: only these boundaries retake the snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context.occasion, context.season, context.temperature, context.indoorAc, todayVisit, styleFeedback.loading],
  );
  const lookContext = useMemo<StyleContext>(
    () => ({ ...context, rotationCounts: history.rotationCounts, memory: history.memory }),
    [context, history],
  );
  const built = useMemo(() => buildLook(store.wardrobe, lookContext), [store.wardrobe, lookContext]);
  // "Swap a piece": the ids of an outfit the person composed. The displayed look
  // is rebuilt from the live Closet every time, so it can never show a piece that
  // was removed or made unavailable, and the one `result` below is what the rack
  // previews, Save look stores and feedback is attributed to.
  const [manualIds, setManualIds] = useState<string[] | null>(null);
  const [manualNotice, setManualNotice] = useState("");
  const manual = useMemo(
    () => (manualIds ? manualLook(store.wardrobe, lookContext, manualIds) : null),
    [manualIds, store.wardrobe, lookContext],
  );
  useEffect(() => {
    if (manualIds && !manual) {
      setManualIds(null);
      setManualNotice("A piece in your swapped outfit changed in your Closet, so Today is showing the suggested look again.");
    }
  }, [manualIds, manual]);
  const result = manual ?? built;
  // Any deliberate plan change or whole-look choice (another combination, an
  // alternative, occasion, season, temperature, air-conditioning) starts fresh.
  const changeContext: typeof setContext = (next) => {
    setManualIds(null);
    setManualNotice("");
    setContext(next);
  };
  const swapPiece = (targetId: string, replacementId: string) => {
    // Re-checked against the live Closet at the moment of the tap.
    const offered = swapChoices(store.wardrobe, lookContext, result.items, targetId);
    if (!offered?.choices.some((choice) => choice.garment.id === replacementId)) return false;
    const next = swapIds(result.items, targetId, replacementId);
    if (!manualLook(store.wardrobe, lookContext, next)) return false;
    setManualIds(next);
    setManualNotice("");
    return true;
  };
  const collectionLabel = store.profileName
    ? `${store.profileName}’s collection`
    : "Your personal collection";
  const addBlank = () =>
    setEditing({
      id: crypto.randomUUID(),
      name: "",
      category: "Unsorted",
      color: "",
      brand: "",
      size: "",
      image: "👚",
      available: true,
      reviewed: false,
      warmth: "unknown",
      formality: "unknown",
    });
  const saveEdit = (g: Garment) => {
    if (store.wardrobe.some((x) => x.id === g.id)) store.updateGarment(g);
    else store.addGarment(g);
    setEditing(null);
    store.notify("Item updated. Saving to your account…");
  };
  const changeTab = (next: Tab) => {
    if (next === "Add") {
      setUploadOpen(true);
      return;
    }
    if (next === "Today" && tab !== "Today") setTodayVisit((visit) => visit + 1);
    setTab(next);
  };
  if (!store.ready)
    return (
      <main className="loading-screen" role="status">
        {store.loadFailed ? (
          <>
            <p>{store.error}</p>
            <button onClick={() => window.location.reload()}>Try again</button>
          </>
        ) : (
          "Opening your wardrobe…"
        )}
      </main>
    );
  return (
    <main>
      <Sidebar
        tab={tab}
        onTab={changeTab}
        profileId={store.profileId}
        profileName={store.profileName || "My wardrobe"}
        onSignIn={() => setProfileOpen(true)}
        onSignOut={store.signOut}
      />
      <section className="main">
        {store.error && (
          <div role="alert" className="save-warning">
            <p>{store.error} Export your draft before reloading.</p>
            <button onClick={() => void store.exportBackup()}>
              Export draft
            </button>
            <button onClick={store.retrySave}>Retry save</button>
          </div>
        )}
        <header className="topbar">
          <div className="mobile-brand">
            <HangerMark /> Style Studio
          </div>
          <button
            className="profile-button"
            onClick={() => setProfileOpen(true)}
          >
            <UserRound size={17} />
            {store.profileName || "My wardrobe"}
          </button>
        </header>
        {!uploadOpen && (
          <AnalysisBanner
            jobs={analysisJobs}
            onOpen={() => setUploadOpen(true)}
          />
        )}
        <MotionConfig reducedMotion="user">
            <motion.div
              key={tab}
              className="tab-screen"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
            >
        {tab === "Today" && (
          <TodayView
            wardrobe={store.wardrobe}
            result={result}
            context={context}
            rotationCounts={history.rotationCounts}
            memory={history.memory}
            onContext={changeContext}
            manual={{ active: !!manual, notice: manualNotice }}
            onSwapPiece={swapPiece}
            onResetManual={() => { setManualIds(null); setManualNotice(""); }}
            onSave={() =>
              store.saveLook(
                result.items,
                result.message,
                context.occasion,
                context.season && context.season !== "any"
                  ? context.season
                  : undefined,
              )
            }
            onAddPhotos={() => setUploadOpen(true)}
            onSample={store.loadSample}
            onEdit={setEditing}
            onMarkLaundry={store.markGarmentLaundry}
            onFeedback={async (decision, reason, localDate, reasonItemId) => {
              await styleFeedback.record({
                decision, reason, reasonItemId, itemIds: result.items.map((item) => item.id),
                occasion: context.occasion, temperature: context.temperature, indoorAc: !!context.indoorAc, localDate,
              });
              store.notify(decision === "wore" ? "Added to your wear history." : "Thanks—your choice was saved.");
            }}
          />
        )}
        {tab === "My wardrobe" && (
          <WardrobeView
            wardrobe={store.wardrobe}
            collectionLabel={collectionLabel}
            onUpload={() => setUploadOpen(true)}
            onAddBlank={addBlank}
            onEdit={setEditing}
          />
        )}
        {tab === "Plan" && (
          <SavedView
            looks={store.looks}
            wardrobe={store.wardrobe}
            onCreate={store.saveLook}
            onUpdate={store.updateLook}
            onRemove={store.removeLook}
            onExplore={() => changeTab("Today")}
          />
        )}
        {tab === "Insights" && (
          <InsightsView insights={styleFeedback.insights} wardrobe={store.wardrobe} loading={styleFeedback.loading} error={styleFeedback.error} />
        )}
            </motion.div>
        </MotionConfig>
        <footer>
          <span>PRIVATE TO YOUR ACCOUNT · {store.status.toUpperCase()}</span>
          <button className="text-link" onClick={store.exportBackup}>
            <Download size={13} /> Export backup
          </button>
          <label className="backup-import">
            Restore backup
            <input
              aria-label="Restore backup"
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void store.importBackup(file);
                e.target.value = "";
              }}
            />
          </label>
          <LaunchInfoLinks />
        </footer>
      </section>
      {store.toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {store.toast}
        </div>
      )}
      {profileOpen && (
        <AccountDialog
          userId={user.id}
          name={user.name}
          email={user.email}
          hasUnsavedChanges={store.hasUnsavedChanges}
          onExportBackup={store.exportBackup}
          onClose={() => setProfileOpen(false)}
        />
      )}
      {store.backupReview && <BackupLookReview
        backup={store.backupReview.data}
        repeat={store.backupReview.repeat}
        onClose={store.cancelBackupReview}
        onRestore={(backup) => {
          if (store.backupReview) store.mergeBackup(backup, store.backupReview.digest);
        }}
      />}
      {uploadOpen && (
        <UploadDialog
          accountId={user.id}
          wardrobe={store.wardrobe}
          // Resolves only after the server acknowledged the saved wardrobe;
          // the dialog closes itself afterwards. A rejection keeps the dialog,
          // the photo results and the review choices.
          onSave={async (items) => {
            await store.commitGarments(items);
            changeTab("My wardrobe");
            store.notify(`${items.length} items added and saved`);
          }}
          onClose={() => setUploadOpen(false)}
          onManual={() => {
            setUploadOpen(false);
            addBlank();
          }}
        />
      )}
      {editing && (
        <ItemEditor
          key={editing.id}
          garment={editing}
          savedLookCount={store.looks.filter((look) => look.items.some((item) => item.id === editing.id)).length}
          emptiedLookCount={store.looks.filter((look) =>
            look.items.length > 0 && look.items.every((item) => item.id === editing.id)).length}
          onSave={saveEdit}
          onRemove={(id) => {
            store.removeGarment(id);
            setEditing(null);
          }}
          onAddFromPhoto={() => setUploadOpen(true)}
          onClose={() => setEditing(null)}
        />
      )}
    </main>
  );
}
