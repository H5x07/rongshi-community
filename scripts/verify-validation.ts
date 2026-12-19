import { parseScheduleDate, validateSchedulePair } from "../lib/schedule-validation";

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
assert(parseScheduleDate("2026-02-28T12:00Z") instanceof Date, "valid UTC time rejected");
assert(parseScheduleDate("2026-02-28T12:00+08:00") instanceof Date, "valid offset time rejected");
for (const invalid of ["2026-02-30T12:00Z", "2026-02-28T12:00", "2026-02-28T25:00Z", "bad"]) {
  try { parseScheduleDate(invalid); throw new Error(`accepted invalid schedule: ${invalid}`); } catch (error) { if (error instanceof Error && error.message.startsWith("accepted")) throw error; }
}
try { validateSchedulePair(new Date("2026-01-01T01:00:00Z"), new Date("2026-01-01T01:00:00Z")); throw new Error("accepted equal schedule pair"); } catch (error) { if (error instanceof Error && error.message.startsWith("accepted")) throw error; }
console.log("schedule validation passed: explicit offset, calendar, malformed, and end-after-start checks");
