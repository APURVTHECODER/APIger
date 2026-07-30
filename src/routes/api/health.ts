import { createFileRoute } from "@tanstack/react-router";

async function handleHealth(): Promise<Response> {
  const status: Record<string, any> = {
    status: "healthy",
    timestamp: new Date().toISOString(),
    services: {
      server: "up",
      database: "unknown",
    },
  };

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    
    // Perform a quick database ping query to check Supabase DB health
    const start = Date.now();
    const { error } = await supabaseAdmin.from("projects").select("id").limit(1);
    const duration = Date.now() - start;

    if (error) {
      status.status = "unhealthy";
      status.services.database = `down: ${error.message}`;
    } else {
      status.services.database = `up (${duration}ms)`;
    }
  } catch (dbErr: any) {
    status.status = "unhealthy";
    status.services.database = `error: ${dbErr.message || "Failed to load supabase admin"}`;
  }

  return Response.json(status, {
    status: status.status === "healthy" ? 200 : 503,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: handleHealth,
    },
  },
});
