import type { Metadata } from "next";
import { SessionProvisionClient } from "@/components/session/SessionProvisionClient";

export const metadata: Metadata = {
  title: "Smudge | Scoped Autonomy Setup",
  description: "Provision a non-custodial scoped agent key on Ink Chain (57073).",
};

export default function SessionPage() {
  return <SessionProvisionClient />;
}
