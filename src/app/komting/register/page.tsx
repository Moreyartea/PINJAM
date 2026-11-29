import { KomtingRegistrationFlow } from "@/features/komting/komting-registration-flow";

export default function KomtingRegisterPage() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center p-4 sm:py-10 bg-[var(--color-bg)]"
    >
      <KomtingRegistrationFlow />
    </main>
  );
}
