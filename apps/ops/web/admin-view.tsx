import { AdminPanel, createAdminKitClient } from "niway-admin-kit/admin";
import "niway-admin-kit/admin.css";
import { signOut } from "./api";

const client = createAdminKitClient();

export default function AdminView({ user }: { user: { email: string } }) {
  return (
    <AdminPanel
      client={client}
      branding={{ appName: "Yui Ops" }}
      locale="en"
      user={user}
      onSignOut={signOut}
    />
  );
}
