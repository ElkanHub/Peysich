"use server";
import { schoolToday } from "@/core/clock";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { books, loans } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { findChild } from "@/core/find-child";
import { withFlash } from "@/lib/flash";
import { uid } from "@/lib/utils";

export async function addBook(slug: string, f: FormData) {
  const { school } = await requireModule(slug, "library", ["admin", "teacher"]);
  await db.insert(books).values({
    id: uid(), schoolId: school.id, title: String(f.get("title")),
    author: String(f.get("author") || "") || null, copies: Number(f.get("copies")) || 1,
  });
  revalidatePath(`/library`);
  redirect(`/library?flash=saved`);
}

export async function loanBook(slug: string, bookId: string, f: FormData) {
  const { school } = await requireModule(slug, "library", ["admin", "teacher"]);
  const s = await findChild(school.id, f.get("child"));
  if ("error" in s) redirect(withFlash("/library", s.error, { error: true }));
  const [b] = await db.select().from(books).where(and(eq(books.id, bookId), eq(books.schoolId, school.id)));
  if (!b) redirect(withFlash("/library", "That book is no longer here.", { error: true }));
  const out = await db.$count(loans, and(eq(loans.bookId, bookId), isNull(loans.returnedAt)));
  if (out >= b.copies) redirect(withFlash("/library", `Every copy of ${b.title} is out.`, { error: true }));
  await db.insert(loans).values({
    id: uid(), schoolId: school.id, bookId, studentId: s.id,
    loanedAt: schoolToday(school),
  });
  revalidatePath(`/library`);
  redirect(withFlash("/library", `${b.title} lent to ${s.name}.`));
}

export async function returnLoan(slug: string, loanId: string) {
  const { school } = await requireModule(slug, "library", ["admin", "teacher"]);
  await db.update(loans).set({ returnedAt: schoolToday(school) })
    .where(and(eq(loans.id, loanId), eq(loans.schoolId, school.id)));
  revalidatePath(`/library`);
  redirect(withFlash("/library", "Book returned."));
}
