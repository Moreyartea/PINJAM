import type { Metadata } from "next";
import { StaffInvitationView } from "@/features/auth/staff-invitation-view";
export const metadata: Metadata = {
  title: "Terima Undangan STAFF",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};
export default function Page() {
  return (
    <main id="main-content" className="min-h-screen flex items-center justify-center p-4">
      <StaffInvitationView />
    </main>
  );
}
