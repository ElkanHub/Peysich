import { eq, and, isNull } from "drizzle-orm";
import { db } from "@/db";
import { books, loans, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addBook, loanBook, returnLoan } from "./actions";
import { childNames } from "@/core/find-child";
import { fmtDate } from "@/lib/day";
import { Fold } from "@/ui/person";
import { Card, Empty, Field, PageHeader, Row, RowList, SectionHead, inputCls, btnCls, btnGhostCls } from "@/ui/kit";
import { SubmitButton } from "@/ui/feedback";

export default async function LibraryPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireModule(slug, "library", ["admin", "teacher"]);
  const [bks, open] = await Promise.all([
    db.select().from(books).where(eq(books.schoolId, school.id)).orderBy(books.title),
    db.select({
      id: loans.id, loanedAt: loans.loanedAt, title: books.title,
      firstName: students.firstName, lastName: students.lastName,
    }).from(loans)
      .innerJoin(books, eq(loans.bookId, books.id))
      .innerJoin(students, eq(loans.studentId, students.id))
      .where(and(eq(loans.schoolId, school.id), isNull(loans.returnedAt))),
  ]);
  const outByBook = new Map<string, number>();
  const allOpen = await db.select().from(loans)
    .where(and(eq(loans.schoolId, school.id), isNull(loans.returnedAt)));
  for (const l of allOpen) outByBook.set(l.bookId, (outByBook.get(l.bookId) ?? 0) + 1);

  const names = await childNames(school.id);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Library" sub="The school's books, and which child has each one." />
      {open.length > 0 && (
        <>
          <SectionHead title="Out now" sub={`${open.length}`} className="mt-0" />
          <RowList>
            {open.map((l) => (
              <Row key={l.id} title={l.title} sub={`${l.firstName} ${l.lastName}, since ${fmtDate(l.loanedAt)}`}
                trailing={<form action={returnLoan.bind(null, slug, l.id)}><SubmitButton className={btnGhostCls} pendingText="Saving…">Returned</SubmitButton></form>} />
            ))}
          </RowList>
        </>
      )}
      {bks.length > 0 ? (
        <>
          <SectionHead title="Books" />
          <div className="rounded-lg bg-card px-4 shadow-[var(--shadow-sm)]">
            {bks.map((b) => {
              const avail = b.copies - (outByBook.get(b.id) ?? 0);
              return (
                <Fold key={b.id} title={b.title} hint={<>{b.author ? `${b.author} · ` : ""}<span className={avail ? "" : "text-danger"}>{avail ? `${avail} of ${b.copies} on the shelf` : "All out"}</span></>}>
                  {avail > 0 ? (
                    <form action={loanBook.bind(null, slug, b.id)} className="flex items-end gap-2">
                      <div className="min-w-0 flex-1 sm:max-w-80"><Field label="Who is taking it?"><input name="child" list="children" required autoComplete="off" placeholder="Type the child's name" className={inputCls} /></Field></div>
                      <SubmitButton className={btnCls} pendingText="Saving…">Lend</SubmitButton>
                    </form>
                  ) : <p className="text-[14.5px] text-muted-foreground">Every copy is out. It can be lent again when one comes back.</p>}
                </Fold>
              );
            })}
          </div>
        </>
      ) : <Empty art="empty-students" title="No books yet" hint="Add the books your library has, then lend them to children and see who has what." />}
      <Card className="mt-5">
        <h2 className="text-[16px] font-semibold">Add a book</h2>
        <form action={addBook.bind(null, slug)} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[2fr_2fr_6rem_auto] sm:items-end">
          <Field label="Title"><input name="title" required className={inputCls} /></Field>
          <Field label="Author" optional><input name="author" className={inputCls} /></Field>
          <Field label="Copies"><input name="copies" type="number" min={1} defaultValue={1} required className={inputCls} /></Field>
          <SubmitButton className={btnCls} pendingText="Adding…">Add book</SubmitButton>
        </form>
      </Card>
      <datalist id="children">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>
  );
}
