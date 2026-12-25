import { getPublicBaseUrl, INK_CHAIN_ID, isDryRun } from "@/lib/mcp/config";
import { getSupabaseClient, inspectSupabaseKeyRole } from "@/lib/mcp/supabase";

export async function GET(req: Request) {
  return Response.json({
    ok: true,
    service: "smudge-mcp",
    baseUrl: getPublicBaseUrl(req),
    mcpEndpoint: `${getPublicBaseUrl(req)}/mcp`,
    chainId: INK_CHAIN_ID,
    dryRun: isDryRun(),
    store: getSupabaseClient() ? "supabase" : "unconfigured",
    supabaseKeyRole: inspectSupabaseKeyRole(),
  });
}
