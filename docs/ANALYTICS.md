# Analytics: how it is put together

One rule: **every number is a group of children, and can be opened down to their names.**

- `modules/analytics/facts.ts` reads one term, live, into one record per child (register, bill,
  marks) with the class of *that* year. Nothing is stored; there is no snapshot to refresh.
- `modules/analytics/math.ts` does all the sums from those records (`pnpm run check:analytics`).
- `modules/analytics/insights.ts` turns them into the sentences under "What stands out". Each rule
  has a threshold, so an ordinary week says little.
- `app/s/[school]/analytics/` draws the sections. The address holds every choice:
  `s` section, `c` class or part of the school, `t` term, `sub` subject, `by` breakdown, `l` list.

| Section | The question | Broken down by | Names |
|---|---|---|---|
| Summary | What needs me? | what stands out | two or more problems together |
| Attendance | Who is not coming, and where? | class, weekday, girls and boys | away now, often away, often late |
| Scores | Where is learning weak? | class, subject, class and subject | below 50, dropped, improved |
| Money | Is the money coming as it should? | class, family, type of fee, how paid | owes, paid nothing, old debt, no bill |
| Children | Are we growing, and why do they leave? | class size, girls and boys, reasons | new, left, did not come back |
| Teachers | Is the daily work done, and fairly shared? | registers, score sheets, lessons, homework | teachers |

Choices worth knowing:

- **Scores count a test once half the class has a mark in it**, over the weight of the tests counted.
  Before the exam, 32 out of a possible 40 is 80%. With everything in, it is the report card's total.
- **"Last term" for a class means the same children**, wherever they sat then.
- **Fees are compared with the same week of last term**, not with its end.
- **Teachers are not ranked by marks.** Results depend on the class a teacher was given.
- Often away is one day in ten or more, once ten days have been marked.
