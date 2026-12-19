import { eq } from "drizzle-orm";
import { db } from "./db";
import { projectModules, voteResponses, votes } from "./db/schema";
type Transaction = Pick<typeof db, "select" | "update">;

export function settleModuleVote(tx: Transaction, module: typeof projectModules.$inferSelect, now: Date) {
  if (module.moduleType !== "vote") return;
  const config = JSON.parse(module.config) as Record<string, unknown>;
  if (config.settlement) return;
  const vote = tx.select().from(votes).where(eq(votes.moduleId, module.id)).get();
  if (!vote) return;
  const options = JSON.parse(vote.options) as string[];
  const responses = tx.select().from(voteResponses).where(eq(voteResponses.voteId, vote.id)).all();
  const counts = options.map((option) => ({ option, count: responses.filter((row) => row.option === option).length }));
  const highest = Math.max(0, ...counts.map((row) => row.count));
  const winners = counts.filter((row) => responses.length > 0 && (config.settlementMode === "best" ? row.count === highest : config.passRule === "majority" ? row.count * 2 > responses.length : config.passRule === "twoThirds" ? row.count * 3 >= responses.length * 2 : row.count * 100 >= responses.length * vote.passThreshold)).map((row) => row.option);
  tx.update(projectModules).set({ config: JSON.stringify({ ...config, settlement: { mode: config.settlementMode ?? "threshold", total: responses.length, counts, winners, settledAt: now.toISOString() } }), updatedAt: now }).where(eq(projectModules.id, module.id)).run();
}
