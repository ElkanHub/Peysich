import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { feeInvoiceLines, feeInvoices, feeTypes, guardians, studentGuardians } from "@/db/schema";
import { fmtDate } from "@/lib/day";
import { termWeeks } from "@/core/calendar";
import { collected, owes, paidByWeek, payState, share, sum, weekOf, type Kid } from "@/modules/analytics/math";
import { cedis } from "@/modules/analytics/insights";
import { Bars, ByPick, Change, Headline, Names, Panelled, Parts, first, pc, type Bar, type View } from "./bits";
import { Trend } from "./trend";

const HOW: Record<string, string> = { momo: "Mobile money", cash: "Cash", bank: "Bank", card: "Card" };

/** What has come in, whether that is normal for this week of term, and who owes the rest. */
export async function Money({ v }: { v: View }) {
  const { f, prev } = v, billed = f.kids.filter((k) => k.billed !== null), total = sum(billed, (k) => k.billed!), owed = sum(billed, owes);
  const got = collected(f.kids), weeks = termWeeks(f.term).length;
  const week = f.live && f.today <= f.term.endsAt ? Math.max(0, Math.min(weeks - 1, weekOf(f.term.startsAt, f.today))) : weeks - 1;
  const line = paidByWeek(f.pays, total, f.term.startsAt, week + 1);
  const pBilled = prev ? sum(prev.kids, (k) => k.billed ?? 0) : 0;
  const old = prev && pBilled ? paidByWeek(prev.pays, pBilled, prev.term.startsAt, termWeeks(prev.term).length) : null;
  const then = old ? old[Math.min(week, old.length - 1)] : null;
  const here = f.kids.filter((k) => !f.live || k.status === "active" || k.billed !== null);
  const lists: Record<string, Kid[]> = {
    none: here.filter((k) => payState(k) === "none"), part: here.filter((k) => payState(k) === "part"), full: here.filter((k) => payState(k) === "full"),
    nobill: here.filter((k) => payState(k) === "nobill"), old: here.filter((k) => k.brought > 0 && owes(k) > 0), owe: here.filter((k) => owes(k) > 0),
  };
  const list = v.list in lists ? v.list : lists.owe.length ? "owe" : total ? "full" : "nobill";
  const by = v.by || (v.one ? "family" : "class");
  const before = new Map(prev?.classes.map((c) => [c.id, collected(prev.kids.filter((k) => k.classId === c.id))]) ?? []);

  let rows: Bar[] = [], sub = "";
  if (by === "class") {
    sub = "The class owing the most is first. Tap one to see the children.";
    rows = f.classes.map((c) => ({ c, k: billed.filter((x) => x.classId === c.id) })).filter((x) => x.k.length).map(({ c, k }) => ({
      key: c.id, label: c.name, v: sum(k, owes), show: cedis(sum(k, owes)), sub: `${k.filter((x) => owes(x) > 0).length} of ${k.length} children owe`,
      note: `${pc(collected(k))} in${before.get(c.id) != null && !f.live ? `, ${pc(before.get(c.id))} last term` : ""}`, href: v.go({ c: c.id, by: null, l: null, p: null }),
    })).sort((a, b) => b.v - a.v);
  } else if (by === "family") {
    sub = "Brothers and sisters together. One call can settle several bills.";
    const owing = new Map(lists.owe.map((k) => [k.id, k]));
    const links = owing.size ? await db.select({ s: studentGuardians.studentId, g: guardians.id, name: guardians.name, phone: guardians.phone, main: studentGuardians.isPrimary })
      .from(studentGuardians).innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(and(eq(guardians.schoolId, v.school.id), inArray(studentGuardians.studentId, [...owing.keys()]))) : [];
    // each child under one parent only (the main one), or the family's debt would count twice
    const of = new Map<string, (typeof links)[number]>();
    for (const l of links) if (!of.has(l.s) || (l.main && !of.get(l.s)!.main)) of.set(l.s, l);
    const fam = new Map<string, { name: string; phone: string; kids: Kid[] }>();
    for (const [s, l] of of) { if (!fam.has(l.g)) fam.set(l.g, { name: l.name, phone: l.phone, kids: [] }); fam.get(l.g)!.kids.push(owing.get(s)!); }
    rows = [...fam.entries()].map(([id, x]) => ({ key: id, label: x.name, v: sum(x.kids, owes), show: cedis(sum(x.kids, owes)), sub: x.kids.map((k) => first(k.name)).join(", "), note: x.phone, href: `/guardians/${id}` }))
      .sort((a, b) => b.v - a.v).slice(0, 15);
    if (owing.size > of.size) rows.push({ key: "none", label: "No parent on file", v: sum([...owing.values()].filter((k) => !of.has(k.id)), owes), show: cedis(sum([...owing.values()].filter((k) => !of.has(k.id)), owes)), sub: `${owing.size - of.size} children with nobody to call`, tone: "warning" });
  } else if (by === "fee") {
    sub = "What the bills are made of. Discounts are money given up.";
    const ids = billed.map((k) => k.id);
    const lines = ids.length ? await db.select({ src: feeInvoiceLines.source, name: feeTypes.name, label: sql<string>`min(${feeInvoiceLines.label})`, p: sql<number>`sum(${feeInvoiceLines.amountPesewas})::float8`, n: sql<number>`count(distinct ${feeInvoices.studentId})::int` })
      .from(feeInvoiceLines).innerJoin(feeInvoices, eq(feeInvoices.id, feeInvoiceLines.invoiceId)).leftJoin(feeTypes, eq(feeTypes.id, feeInvoiceLines.feeTypeId))
      .where(and(eq(feeInvoices.schoolId, v.school.id), eq(feeInvoices.termId, f.term.id), inArray(feeInvoices.studentId, ids))).groupBy(feeInvoiceLines.source, feeTypes.name) : [];
    const m = new Map<string, { p: number; n: number }>();
    for (const l of lines) {
      const k = l.src === "carry_forward" ? "Owed from earlier terms" : l.src === "scholarship" ? "Scholarships and discounts" : l.src === "late_fee" ? "Late fees" : l.src === "adjustment" ? "Changes made by hand" : l.name ?? l.label;
      const o = m.get(k) ?? { p: 0, n: 0 }; m.set(k, { p: o.p + Number(l.p), n: Math.max(o.n, l.n) });
    }
    rows = [...m.entries()].map(([k, x]) => ({ key: k, label: k, v: Math.abs(x.p), show: `${x.p < 0 ? "−" : ""}${cedis(Math.abs(x.p))}`, sub: `${x.n} children`, note: x.p > 0 ? `${pc(share(x.p, total))} of all bills` : "given up", tone: x.p < 0 ? "warning" as const : "data" as const })).sort((a, b) => b.v - a.v);
  } else {
    sub = "How parents pay the school.";
    const m = new Map<string, { p: number; n: number }>();
    for (const p of f.pays) { const k = HOW[p.method] ?? "Other", o = m.get(k) ?? { p: 0, n: 0 }; m.set(k, { p: o.p + p.pesewas, n: o.n + 1 }); }
    const all = sum(f.pays, (p) => p.pesewas);
    rows = [...m.entries()].map(([k, x]) => ({ key: k, label: k, v: x.p, show: cedis(x.p), sub: `${x.n} payment${x.n === 1 ? "" : "s"}`, note: pc(share(x.p, all)) })).sort((a, b) => b.v - a.v);
  }

  return (
    <>
      <Panelled title="Fees collected" sub={f.live ? "Share of this term's bills paid, week by week" : `Share of ${f.term.name}'s bills paid. What was left went onto the next bill.`}>
        <Headline value={pc(got)} label={total ? `${cedis(total - owed)} of ${cedis(total)}` : "No bills made yet"}
          aside={total > 0 && <div className="text-[14px]"><p className="text-muted-foreground">Still owed</p><p className="text-[19px] font-semibold text-danger" data-nums="">{cedis(owed)}</p></div>}>
          <Change now={got} was={then} unit="%" against={f.live && f.today <= f.term.endsAt ? "this time last term" : "last term"} />
        </Headline>
        {total > 0 && <Trend now={line} before={old} nowLabel={f.term.name} beforeLabel={prev?.term.name} what="Share of the bills paid" />}
      </Panelled>

      {total > 0 && <Panelled title="Who has paid" sub="Tap one to list the children.">
        <Parts active={v.list} parts={[
          { key: "full", label: "paid in full", n: lists.full.length, fill: "bg-success", href: v.go({ l: "full", p: null }) + "#names" },
          { key: "part", label: "paid part", n: lists.part.length, sub: lists.part.length ? `owe ${cedis(sum(lists.part, owes))}` : undefined, fill: "bg-warning", href: v.go({ l: "part", p: null }) + "#names" },
          { key: "none", label: "paid nothing", n: lists.none.length, sub: lists.none.length ? `owe ${cedis(sum(lists.none, owes))}` : undefined, fill: "bg-danger", href: v.go({ l: "none", p: null }) + "#names" },
          { key: "nobill", label: "have no bill", n: lists.nobill.length, fill: "bg-border-strong", href: v.go({ l: "nobill", p: null }) + "#names" },
        ]} />
      </Panelled>}

      {total > 0 && <Panelled title={by === "fee" ? "What was charged" : by === "how" ? "How it was paid" : "Where the debt is"} sub={sub}>
        <ByPick active={by} href={(k) => v.go({ by: k })} options={[...(v.one ? [] : [["class", "Class"] as [string, string]]), ["family", "Family"], ["fee", "Type of fee"], ["how", "How paid"]]} />
        <Bars rows={rows} empty={by === "family" ? "Nobody owes anything." : "Nothing recorded yet."} />
      </Panelled>}

      <Names v={{ ...v, list }} title="Which children" tab="fees"
        chips={[["owe", "Owe money", lists.owe.length], ["none", "Paid nothing", lists.none.length], ["part", "Paid part", lists.part.length], ["old", "Old debt", lists.old.length], ["nobill", "No bill", lists.nobill.length], ["full", "Paid in full", lists.full.length]]}
        rows={lists[list].map((k) => ({ k })).sort((a, b) => owes(b.k) - owes(a.k) || a.k.name.localeCompare(b.k.name))}
        line={({ k }) => list === "nobill" ? "no bill made this term" : list === "old" ? `${cedis(k.brought)} from earlier terms` : `${k.paid ? `paid ${cedis(k.paid)} of ${cedis(k.billed!)}` : "nothing paid"}${k.due && owes(k) > 0 && f.live && k.due < f.today ? `, due ${fmtDate(k.due)}` : ""}`}
        end={({ k }) => list === "nobill" ? "" : list === "full" ? "Paid" : cedis(owes(k))}
        none={{ owe: "Nobody owes anything.", none: "Everybody billed has paid something.", part: "Nobody has paid only part.", old: "No debt from earlier terms.", nobill: "Every child has a bill.", full: "Nobody has paid in full yet." }[list]!} />
    </>
  );
}
