import { eq, and, isNull } from "drizzle-orm";
import { db } from "@/db";
import { books, loans, students } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { addBook, loanBook, returnLoan } from "./actions";
import { childNames } from "@/core/find-child";
import { fmtDate } from "@/lib/day";
import { Sheet, SheetForm } from "@/ui/sheet";
import { Empty, Field, PageHeader, Row, RowList, SectionHead, inputCls, btnGhostCls } from "@/ui/kit";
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

  const add = (
    <Sheet id="new" label="Add a book" title="Add a book">
      <SheetForm action={addBook.bind(null, slug)} save="Add book" pending="Adding…">
        <Field label="Title"><input name="title" required className={inputCls} /></Field>
        <Field label="Author" optional><input name="author" className={inputCls} /></Field>
        <Field label="Copies"><input name="copies" type="number" min={1} defaultValue={1} required className={inputCls + " !w-28"} /></Field>
      </SheetForm>
    </Sheet>
  );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Library" sub="The school's books, and which child has each one." action={add} />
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
          <RowList>
            {bks.map((b) => {
              const avail = b.copies - (outByBook.get(b.id) ?? 0);
              const shelf = <span className={avail ? "text-muted-foreground" : "text-danger"}>{avail ? `${avail} of ${b.copies} in` : "All out"}</span>;
              return avail > 0 ? (
                <Sheet key={b.id} id={`lend-${b.id}`} look="row" rowTitle={b.title} rowSub={b.author} rowEnd={shelf} title={`Lend ${b.title}`} sub={`${avail} of ${b.copies} on the shelf`}>
                  <SheetForm action={loanBook.bind(null, slug, b.id)} save="Lend it">
                    <Field label="Who is taking it?"><input name="child" list="children" required autoComplete="off" placeholder="Type the child's name" className={inputCls} /></Field>
                  </SheetForm>
                </Sheet>
              ) : <Row key={b.id} title={b.title} sub={b.author ?? undefined} trailing={shelf} />;
            })}
          </RowList>
        </>
      ) : <Empty art="empty-students" title="No books yet" hint="Add the books your library has, then lend them to children and see who has what." />}
      <datalist id="children">{names.map((n) => <option key={n} value={n} />)}</datalist>
    </div>
  );
}
