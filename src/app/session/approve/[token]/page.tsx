import type { Metadata } from "next";
import { Suspense } from "react";
import { ApprovalClient } from "@/components/session/ApprovalClient";

export const metadata: Metadata = {
  title: "Smudge | Approve Guardrail Update",
};

async function ApprovalResolver({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ApprovalClient token={token} />;
}

export default function ApproveSessionPage({
  params,
}: PageProps<"/session/approve/[token]">) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-black font-mono text-sm text-[#8E96B2]">
          Loading...
        </div>
      }
    >
      <ApprovalResolver params={params} />
    </Suspense>
  );
}
