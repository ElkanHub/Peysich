import assert from "node:assert/strict";
import { avgOf, byWeek, byWeekday, cells, collected, inSchool, oftenAway, owes, paidByWeek, payState, reasons, weekOf, type Kid } from "./math";
const kid = (o: Partial<Kid>): Kid => ({ id: "a", name: "A", classId: "c", sex: "female", status: "active", days: 0, absent: 0, late: 0, lastIn: null, streak: 0, billed: null, brought: 0, paid: 0, due: null, marks: new Map(), ...o });
// weeks start on Monday, whatever day the term does (Tue 8 Sep 2026)
assert.equal(weekOf("2026-09-08", "2026-09-08"), 0);
assert.equal(weekOf("2026-09-08", "2026-09-13"), 0);
assert.equal(weekOf("2026-09-08", "2026-09-14"), 1);
assert.equal(weekOf("2026-09-08", "2026-09-01"), -1);
const d = [{ classId: "c", date: "2026-09-08", n: 10, absent: 1, late: 0 }, { classId: "c", date: "2026-09-22", n: 10, absent: 5, late: 1 }];
assert.deepEqual(byWeek(d, "2026-09-08"), [90, null, 50]); // an unmarked week is a gap
assert.equal(inSchool(d), 70);
assert.equal(inSchool([]), null);
assert.deepEqual(byWeekday(d), [null, 30, null, null, null]);
// often away needs both a share and enough days to judge
assert.equal(oftenAway(kid({ days: 5, absent: 5 })), false);
assert.equal(oftenAway(kid({ days: 60, absent: 6 })), true);
assert.equal(oftenAway(kid({ days: 60, absent: 5 })), false);
// money: no bill is not "paid", and one family's credit does not pay another's
assert.equal(payState(kid({})), "nobill");
assert.equal(payState(kid({ billed: 100, paid: 0 })), "none");
assert.equal(payState(kid({ billed: 100, paid: 40 })), "part");
assert.equal(payState(kid({ billed: 100, paid: 100 })), "full");
assert.equal(payState(kid({ billed: 0, paid: 0 })), "full");
assert.equal(collected([kid({ billed: 100, paid: 200 }), kid({ billed: 100, paid: 0 })]), 50);
assert.equal(owes(kid({ billed: 100, paid: 200 })), 0);
assert.deepEqual(paidByWeek([{ pesewas: 20, date: "2026-09-01" }, { pesewas: 30, date: "2026-09-15" }], 100, "2026-09-08", 3), [20, 50, 50]);
const k = kid({ days: 60, absent: 9, billed: 10, marks: new Map([["m", 40], ["e", 44]]) });
assert.equal(avgOf(k), 42);
assert.deepEqual(reasons(k, kid({ marks: new Map([["m", 60]]) })), ["missed 9 of 60 days", "average 42%", "down 18 points since last term", "nothing paid yet"]);
assert.equal(cells([k]).length, 0);
assert.equal(cells([k], 1).length, 2);
console.log("analytics: ok");
