import { getAuthedUser } from "@/lib/supabase/server";

/**
 * Gate for the routes that spend OpenAI money. Requires a verified Supabase
 * session (guests have an anonymous one) and applies a per-user sliding-window
 * limit recorded in Postgres under the caller's own RLS.
 *
 * Returns a Response to send back when the request is refused, or null to let
 * it through.
 */

const WINDOW_SECONDS = 60 * 60;

/** Paid calls per user per hour, across /api/start and /api/respond. A full
 * ten-question interview is eleven calls. */
function hourlyLimit() {
  const configured = Number(process.env.API_RATE_LIMIT_PER_HOUR);
  return Number.isFinite(configured) && configured > 0 ? configured : 60;
}

export async function guardPaidRoute(
  route: "start" | "respond"
): Promise<Response | null> {
  const user = await getAuthedUser();
  if (!user) {
    return Response.json(
      { error: "Your session has expired. Refresh the page to continue." },
      { status: 401 }
    );
  }

  const { data: calls, error } = await user.supabase.rpc("record_api_call", {
    p_route: route,
    p_window_seconds: WINDOW_SECONDS,
  });
  if (error) {
    // Fail open: an outage in the limiter should not take interviews down with
    // it. Logged so it is never silent.
    console.error("[rate-limit] record_api_call failed", {
      route,
      code: error.code,
      message: error.message,
    });
    return null;
  }

  if (calls > hourlyLimit()) {
    return Response.json(
      {
        error:
          "You've hit the practice limit for this hour. Take a breather and try again shortly.",
      },
      { status: 429, headers: { "Retry-After": String(WINDOW_SECONDS) } }
    );
  }
  return null;
}
