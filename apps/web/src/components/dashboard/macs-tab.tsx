import { Laptop, Plus } from "lucide-react";
import { useDevices, useRevokeDevice, type Account, type Device } from "@/lib/account";
import { relativeTime } from "@/lib/account/plan";
import { PageHeading } from "./page-heading";

function statusText(device: Device): string {
  if (device.status === "active") return "Active";
  if (device.status === "expired") return "Expired";
  return device.graceDaysLeft === null ? "Offline" : `Offline · ${device.graceDaysLeft} days left`;
}

export function MacsTab({ seats, now = new Date() }: { seats: Account["seats"]; now?: Date }) {
  const devices = useDevices();
  const revoke = useRevokeDevice();

  return (
    <>
      <PageHeading id="macs-heading" title="Your Macs">
        {seats.used} of {seats.included} activations used. Activate a new Mac by signing out of an
        old one, or add a seat.
      </PageHeading>

      <div className="yd-card yd-card--list">
        {devices.isPending ? (
          <p className="yd-empty">Loading your Macs…</p>
        ) : devices.isError ? (
          <p role="alert" className="yd-empty">
            Couldn’t load your Macs.{" "}
            <button type="button" className="yd-link" onClick={() => devices.refetch()}>
              Try again
            </button>
          </p>
        ) : devices.data.length === 0 ? (
          <p className="yd-empty">No Macs activated yet. Install Yui on a Mac to activate it.</p>
        ) : (
          <ul className="yd-list">
            {devices.data.map((device) => (
              <li key={device.id} className="yd-mac">
                <Laptop size={20} aria-hidden="true" className="yd-mac-icon" />
                <div className="yd-mac-text">
                  <div className="yd-mac-name">{device.name}</div>
                  <div className="yd-small yd-faint">
                    macOS {device.osVersion} · Yui {device.appVersion} · last check{" "}
                    {relativeTime(device.lastCheckAt, now)}
                  </div>
                </div>
                <span className={`yd-pill yd-pill--${device.status}`}>
                  <span className="yd-pill-dot" aria-hidden="true" />
                  {statusText(device)}
                </span>
                <button
                  type="button"
                  className="yd-btn yd-btn--ghost"
                  aria-label={`Sign out ${device.name}`}
                  onClick={() => revoke.mutate({ id: device.id })}
                >
                  Sign out
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="yd-addseat" aria-disabled="true">
          <Plus size={15} aria-hidden="true" />
          <span>Add a seat · $4 / month</span>
          <span className="yd-soon">Coming soon</span>
        </div>
      </div>
      {revoke.isError ? (
        <p role="alert" className="yd-error">
          Couldn’t sign that Mac out. It’s back in the list; try again.
        </p>
      ) : null}

      <div className="yd-card yd-card--note">
        <h2 className="yd-card-title">Activating a new Mac</h2>
        <p className="yd-body">
          Install Yui, open it, and choose “Activate with account”. It opens this site, you confirm,
          and the Mac is signed in for good — no password in the app, ever. Offline, the license
          stays valid for 14 days between checks.
        </p>
      </div>
    </>
  );
}
