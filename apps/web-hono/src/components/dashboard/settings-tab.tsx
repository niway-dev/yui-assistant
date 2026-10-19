import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { accountKeys, type AccountUser } from "@/lib/account";
import { authClient } from "@/lib/auth/auth-client";
import { PageHeading } from "./page-heading";

const GENERIC_ERROR = "Couldn’t save your name. Please try again.";

/**
 * `/settings`: the name (editable through better-auth `updateUser`), the email
 * (read-only), sign out of this browser, and how to delete the account.
 */
export function SettingsTab({ user, onSignOut }: { user: AccountUser; onSignOut: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user.name ?? "");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim();
  const unchanged = trimmed === (user.name ?? "");

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || unchanged || trimmed.length === 0) return;
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      const { error: updateError } = await authClient.updateUser({ name: trimmed });
      if (updateError) {
        setError(updateError.message || GENERIC_ERROR);
      } else {
        setSaved(true);
        await queryClient.invalidateQueries({ queryKey: accountKeys.account });
      }
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <PageHeading id="settings-heading" title="Settings">
        Your name and how you sign in.
      </PageHeading>

      <form className="yd-card yd-form" onSubmit={save} noValidate>
        <div className="yd-field">
          <label className="yd-label" htmlFor="settings-name">
            Name
          </label>
          <input
            id="settings-name"
            type="text"
            name="name"
            autoComplete="name"
            className="yd-input"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSaved(false);
            }}
          />
        </div>
        <div className="yd-field">
          <label className="yd-label" htmlFor="settings-email">
            Email
          </label>
          <input
            id="settings-email"
            type="email"
            name="email"
            className="yd-input"
            value={user.email}
            readOnly
          />
          <span className="yd-small yd-faint">
            Your email is how you sign in, so it can’t be changed here.
          </span>
        </div>
        {error ? (
          <p role="alert" className="yd-error">
            {error}
          </p>
        ) : null}
        {saved ? (
          <p role="status" className="yd-small yd-muted">
            Saved.
          </p>
        ) : null}
        <div className="yd-actions">
          <button
            type="submit"
            className="yd-btn yd-btn--primary"
            disabled={pending || unchanged || trimmed.length === 0}
          >
            Save name
          </button>
        </div>
      </form>

      <div className="yd-card">
        <h2 className="yd-card-title">Sign out</h2>
        <p className="yd-body">Ends your session in this browser. Your Macs stay signed in.</p>
        <div className="yd-actions">
          <button type="button" className="yd-btn yd-btn--outline" onClick={onSignOut}>
            Sign out of this browser
          </button>
        </div>
      </div>

      <div className="yd-card yd-card--note">
        <h2 className="yd-card-title">Delete your account</h2>
        <p className="yd-body">
          Account deletion is by email for now. Write to us from the address on this account and
          we’ll remove it.
        </p>
      </div>
    </>
  );
}
