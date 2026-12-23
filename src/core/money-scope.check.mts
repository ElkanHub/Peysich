/** The real-money rule — run: pnpm run check:money */
import assert from "node:assert/strict";
process.env.DATABASE_URL ??= "postgres://x:x@localhost:5432/x"; // imported, never queried
const { isReal, isRealSchool } = await import("./money-scope");

const goLive = new Date("2027-01-10T08:00:00Z");
const before = new Date("2026-12-23T09:00:00Z"), after = new Date("2027-01-11T09:00:00Z");

// test mode (not live yet): every real school's money counts, the test school's never
const test = { liveSince: null, testIds: new Set(["stmarys"]) };
assert.equal(isReal(test, "school-a", before), true);
assert.equal(isReal(test, "stmarys", before), false);
assert.equal(isRealSchool(test, "stmarys"), false);

// live: only money from go-live on counts; the test school still never does
const live = { liveSince: goLive, testIds: new Set(["stmarys"]) };
assert.equal(isReal(live, "school-a", before), false, "test money before go-live is not real");
assert.equal(isReal(live, "school-a", goLive), true, "the go-live moment itself counts");
assert.equal(isReal(live, "school-a", after), true);
assert.equal(isReal(live, "stmarys", after), false);
assert.equal(isReal(live, null, after), false, "money with no school is not school revenue");

console.log("money: ok (test schools never count; nothing before go-live counts)");
