import { logger, schedules, tags } from "@trigger.dev/sdk";
import { checkArcticShift } from "../lib/arctic-shift.js";

// Is Arctic Shift back? Look for runs tagged "arctic-shift:up" in the dashboard.
// Down is an expected answer, so the run succeeds either way.
export const arcticShiftHealth = schedules.task({
  id: "arctic-shift-health",
  // Production only, so an open dev session does not add requests of its own.
  cron: { pattern: "17 9 * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"] },
  maxDuration: 60, // two requests of at most 20 s each, plus the pause
  retry: { maxAttempts: 1 }, // one try a day: the service is run by a volunteer
  run: async () => {
    const health = await checkArcticShift();
    if (health.state === "up") logger.info("ARCTIC SHIFT IS BACK: both calls returned usable data", health);
    else logger.warn(`Arctic Shift is not back yet (${health.state})`, health);
    await tags.add(`arctic-shift:${health.state}`);
    return health;
  },
});
