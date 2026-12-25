import type { Metadata } from "next";
import { DocsPortal } from "@/components/docs/DocsPortal";

export const metadata: Metadata = {
  title: "Docs",
  description:
    "Developer documentation for Smudge MCP Server on Ink Chain (57073) with Scoped Autonomy.",
};

export default function DocsPage() {
  return <DocsPortal />;
}
