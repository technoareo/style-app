"use client";
import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import { authClient } from "../services/authClient";
import { ApiError, loadAnalyticsConsent, saveAnalyticsConsent } from "../data/serverRepository";
export function AccountDialog({
  name,
  email,
  userId,
  hasUnsavedChanges,
  onExportBackup,
  onClose,
}: {
  name: string;
  email: string;
  userId: string;
  hasUnsavedChanges: boolean;
  onExportBackup: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmDiscard, setConfirmDiscard] = useState(false);
  const [analyticsGranted, setAnalyticsGranted] = useState<boolean | null>(null);
  const [analyticsSaving, setAnalyticsSaving] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");
  useEffect(() => {
    let active = true;
    void loadAnalyticsConsent().then(
      ({ granted }) => { if (active) setAnalyticsGranted(granted); },
      () => { if (active) setAnalyticsError("Could not load your usage preference. Reopen account settings to try again."); },
    );
    return () => { active = false; };
  }, [userId]);
  async function updateAnalytics(granted: boolean) {
    setAnalyticsSaving(true);
    setAnalyticsError("");
    try {
      setAnalyticsGranted((await saveAnalyticsConsent(granted, userId)).granted);
    } catch (failure) {
      setAnalyticsError(failure instanceof ApiError && failure.code === "usage_notice_changed"
        ? failure.message : "Could not save your usage preference. Please try again.");
    } finally {
      setAnalyticsSaving(false);
    }
  }
  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const result = await authClient.signOut();
      if (result?.error) throw new Error(result.error.message);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Sign out could not be completed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      const result = await authClient.deleteUser({ password });
      if (result.error) throw new Error(result.error.message);
      const signedOut = await authClient.signOut();
      if (signedOut?.error) throw new Error(signedOut.error.message);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Account could not be deleted.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Your account" onClose={onClose}>
      <p>
        {name} · {email}
      </p>
      <p>
        Your wardrobe and photos are private to this account. Export a backup
        before deleting your account.
      </p>
      <p>
        Your recorded outfit choices stay in your account and help personalize Today and Insights.
        You can download them separately from your wardrobe backup.
      </p>
      <a href="/api/feedback/export" download="style-history.json">
        Download wear and feedback history
      </a>
      <fieldset>
        <legend>Optional usage data</legend>
        <label>
          <input type="checkbox" checked={analyticsGranted === true}
            disabled={analyticsGranted === null || analyticsSaving || busy}
            onChange={(event) => void updateAnalytics(event.target.checked)} />
          Share optional usage data with Style Studio
        </label>
        <p>
          Style Studio records when you save outfit feedback or swap a look. These events are linked to
          your account for export and deletion. They contain no photos, garment details, or reasons.
          Turning this off removes your saved usage events and stops future collection.
          While sharing is on, usage events are kept for up to about 13 months.
        </p>
        {analyticsError && <p role="alert">{analyticsError}</p>}
      </fieldset>
      {hasUnsavedChanges ? (
        <div className="save-warning" role="alert">
          <p>
            Some wardrobe changes have not finished saving yet. Signing out now
            could lose this draft.
          </p>
          <button disabled={busy} onClick={() => void onExportBackup()}>
            Export draft
          </button>
          {!confirmDiscard ? (
            <button disabled={busy} onClick={() => setConfirmDiscard(true)}>
              Discard unsaved changes and sign out…
            </button>
          ) : (
            <>
              <p>
                This signs out now and discards the wardrobe changes that have
                not been saved.
              </p>
              <button disabled={busy} onClick={() => void signOut()}>
                Discard and sign out
              </button>
              <button disabled={busy} onClick={() => setConfirmDiscard(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      ) : (
        <button disabled={busy} onClick={() => void signOut()}>
          Sign out
        </button>
      )}
      <details>
        <summary>Delete account and all saved photos</summary>
        <p>
          Deleting your account immediately removes your sign-in, wardrobe,
          saved looks, photos, wear history and any emails still waiting to be sent from the
          live service. It is not a secure wipe of the server&apos;s storage:
          deleted data can remain in unused database space until it is
          overwritten, and in server backups made before you deleted, which are
          kept for up to 7 days by default. The operator can create encrypted
          backup packages, and plain local backups may also exist; we do not
          promise that every backup is encrypted, stored away from the server
          or tested by restoring it. We keep a pseudonymous deletion record (an
          internal ID and date, not your name or email) so a restored backup
          cannot bring the account back.
        </p>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label>
          Type DELETE to confirm
          <input
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        </label>
        <button
          disabled={busy || confirmation !== "DELETE" || !password}
          onClick={() => void remove()}
        >
          Delete my account
        </button>
      </details>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
