import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("prune expired rate limits", { minutes: 15 }, internal.rateLimits.pruneExpired, {});
crons.interval("prune orphaned sync blobs", { hours: 1 }, internal.sync.pruneOrphanedBlobs, {});

export default crons;
