import Link from "next/link";
import { and, eq, ilike, or, sql, inArray } from "drizzle-orm";
import { db } from "@/db";
import { students, classes, guardians, studentGuardians } from "@/db/schema";
import { requireSchool, getTeacherScope } from "@/core/school-context";
import { r2Enabled, presignDownload } from "@/lib/r2";
import { Sheet } from "@/ui/sheet";
import { StudentForm } from "./student-form";
import { DataTable, Empty, PageHeader, SectionHead, Tr, Td, Badge, Row, RowList, btnGhostCls, btnCls } from "@/ui/kit";
import { Pagination, SearchBox, Filters } from "@/ui/list-controls";
import { PER_PAGE } from "@/lib/utils";
import { admitStudent, discardAdmission } from "./new/actions";
import { SubmitButton } from "@/ui/feedback";

export default async function Students({ params, searchParams }: {
  params: Promise<{ school: string }>;
  searchParams: Promise<{ page?: string; search?: string; classId?: string; status?: string; sex?: string; issues?: string }>;
}) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user } = await requireSchool(slug, ["admin", "teacher"]);
  const isAdmin = ["admin", "platform_admin"].includes(user.role);
  const page = Math.max(1, Number(sp.page) || 1);
  const status = isAdmin && ["active", "alumni", "left", "all"].includes(sp.status ?? "") ? sp.status! : "active";

  // teachers see ONLY the children of their homeroom + subject classes
  const scope = isAdmin ? null : await getTeacherScope(school.id, user.id);
  const myClassIds = scope ? [...scope.allClassIds] : null;
  if (myClassIds && myClassIds.length === 0) {
    return (
      <div>
        <PageHeader title="My students" sub="No classes assigned to you yet" />
        <Empty title="No classes assigned"
          hint="Once your admin assigns you as a class teacher or allocates you subjects, your students appear here." />
      </div>
    );
  }
  const classFilter = sp.classId && (!myClassIds || myClassIds.includes(sp.classId)) ? sp.classId : undefined;

  const where = and(
    eq(students.schoolId, school.id), status === "all" ? inArray(students.status, ["active", "alumni", "left"]) : eq(students.status, status),
    myClassIds ? inArray(students.classId, myClassIds) : undefined,
    // every word must match something: "Ama Mensah" and "Mensah Ama" both find her
    ...(sp.search ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 4).map((w) => or(
      ilike(students.firstName, `%${w}%`), ilike(students.lastName, `%${w}%`), ilike(students.admissionNo, `%${w}%`))),
    classFilter ? eq(students.classId, classFilter) : undefined,
    sp.sex === "male" || sp.sex === "female" ? eq(students.sex, sp.sex) : undefined,
  );

  const [rows, [{ n: count }], cls, drafts, mix] = await Promise.all([
    db.select({
      id: students.id, admissionNo: students.admissionNo, firstName: students.firstName,
      lastName: students.lastName, sex: students.sex, className: classes.name,
      boarding: students.boarding, photoUrl: students.photoUrl, status: students.status, exitDate: students.exitDate,
    }).from(students).leftJoin(classes, eq(students.classId, classes.id))
      .where(where).orderBy(students.lastName, students.firstName)
      .limit(PER_PAGE).offset((page - 1) * PER_PAGE),
    db.select({ n: sql<number>`count(*)` }).from(students).where(where),
    db.select({ id: classes.id, name: classes.name }).from(classes)
      .where(and(eq(classes.schoolId, school.id),
        myClassIds ? inArray(classes.id, myClassIds) : undefined)).orderBy(classes.name),
    isAdmin
      ? db.select({
          id: students.id, firstName: students.firstName, lastName: students.lastName, sex: students.sex, classId: students.classId,
          parent: { name: guardians.name, phone: guardians.phone, relation: guardians.relation },
        }).from(students).leftJoin(studentGuardians, eq(studentGuardians.studentId, students.id)).leftJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
          .where(and(eq(students.schoolId, school.id), eq(students.status, "draft")))
      : [],
    // one grouped query feeds every KPI tile — no N stat queries
    db.select({ status: students.status, boarding: students.boarding, n: sql<number>`count(*)` })
      .from(students).where(eq(students.schoolId, school.id))
      .groupBy(students.status, students.boarding),
  ]);

  const tally = (st: string) => mix.filter((m) => m.status === st).reduce((a, m) => a + Number(m.n), 0);
  const boarderN = mix.filter((m) => m.status === "active" && m.boarding).reduce((a, m) => a + Number(m.n), 0);

  // photo thumbnails: presigned straight from R2 (no Vercel egress), lazy-loaded
  const photo = new Map<string, string>();
  if (r2Enabled)
    await Promise.all(rows.filter((r) => r.photoUrl).map(async (r) =>
      photo.set(r.id, await presignDownload(r.photoUrl!))));

  return (
    <div>
      <PageHeader title={isAdmin ? "Students" : "My students"} sub={status === "all" ? `${count} children, past and present.` : status === "active" ? `${Number(count).toLocaleString("en-GB")} children${boarderN && isAdmin ? `, ${boarderN} boarding` : ""}.` : `${count} ${status === "alumni" ? "finished school" : "left"}.`}
        action={isAdmin ? (
          <Sheet id="new" label="Add a student" title="Add a student" sub="Five things and you are done.">
            <StudentForm action={admitStudent.bind(null, slug, null)} classes={cls} />
          </Sheet>
        ) : undefined} />

      {/* after an import: the rows that did not go in, straight from the URL */}
      {isAdmin && sp.issues && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium">These rows in the sheet need a look — fix them and import again.</p>
            <Link href="/students" className="shrink-0 text-[13px] text-muted-foreground underline-offset-2 hover:underline">Dismiss</Link>
          </div>
          <ul className="mt-1.5 list-inside list-disc space-y-0.5">
            {sp.issues.split("\n").map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          <p className="mt-1.5 text-[13px] text-muted-foreground">Students already imported are skipped by admission number, so re-uploading the whole sheet is safe.</p>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3">
          <p className="text-sm font-medium">Started in Admissions, not yet saved</p>
          <ul className="mt-1.5 space-y-1 text-sm">
            {drafts.filter((d, i) => drafts.findIndex((x) => x.id === d.id) === i).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2">
                <span>{d.firstName} {d.lastName}</span>
                <span className="flex items-center gap-2">
                  <Sheet id={`draft-${d.id}`} look="link" label="Finish" title={`Finish adding ${d.firstName}`} sub="From Admissions. Check these and save.">
                    <StudentForm action={admitStudent.bind(null, slug, d.id)} classes={cls} s={d} parent={d.parent ?? undefined} />
                  </Sheet>
                  <form action={discardAdmission.bind(null, slug, d.id)}>
                    <SubmitButton className="text-xs text-danger underline-offset-2 hover:underline">Discard</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox placeholder="Name or admission no…" />
        <Filters current={{ classId: classFilter, status: isAdmin ? sp.status : undefined, sex: sp.sex }} filters={[
          { name: "classId", allLabel: "All classes", options: cls.map((c) => ({ value: c.id, label: c.name })) },
          ...(isAdmin ? [{ name: "status", allLabel: "Active", options: [{ value: "alumni", label: "Alumni" }, { value: "left", label: "Left" }, { value: "all", label: "Past and present" }] }] : []),
          { name: "sex", allLabel: "All", options: [{ value: "male", label: "Male" }, { value: "female", label: "Female" }] },
        ]} />
      </div>

      {rows.length === 0 ? (
        <Empty art={sp.search || classFilter || sp.sex ? "empty-search" : "empty-students"}
          title={sp.search || classFilter || sp.sex ? "No students match" : "No students yet"}
          hint={sp.search || classFilter || sp.sex
            ? "Try another name, or clear the filters."
            : "Admit your first student, or bring your whole roster in from Excel in one go."}
          action={isAdmin && !(sp.search || classFilter || sp.sex) ? <>
            <Link href="/students?open=new" className={btnCls}>Add a student</Link>
            <Link href="/students/import" className={btnGhostCls}>Import a sheet</Link>
          </> : undefined} />
      ) : (<>
        {/* phone: one row per student — the table below is desktop-only */}
        <RowList className="md:hidden">
          {rows.map((s) => (
            <Row key={s.id} href={`/students/${s.id}`}
              lead={photo.has(s.id)
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={photo.get(s.id)} alt="" width={40} height={40} loading="lazy" decoding="async" className="h-10 w-10 rounded-full object-cover" />
                : `${s.firstName[0]}${s.lastName[0]}`}
              title={`${s.lastName}, ${s.firstName}`}
              sub={<>{s.status === "active" ? s.className ?? "No class" : `${s.status === "alumni" ? "Finished" : "Left"}${s.exitDate ? ` ${s.exitDate.slice(0, 4)}` : ""}`} · <span data-nums="">{s.admissionNo}</span>{s.boarding ? " · boarder" : ""}</>} />
          ))}
        </RowList>
        <div className="max-md:hidden">
        <DataTable head={["Student", "Adm. No", "Sex", "Class", "Type", ""]}>
          {rows.map((s) => (
            <Tr key={s.id}>
              <Td className="font-medium">
                <span className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-[12px] font-semibold text-primary">
                    {photo.has(s.id)
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={photo.get(s.id)} alt="" width={32} height={32}
                          loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      : `${s.firstName[0]}${s.lastName[0]}`}
                  </span>
                  {s.lastName}, {s.firstName}
                </span>
              </Td>
              <Td className="font-mono text-xs">{s.admissionNo}</Td>
              <Td className="capitalize">{s.sex}</Td>
              <Td>{s.status === "active" ? s.className ?? "—" : <Badge>{s.status === "alumni" ? "finished" : "left"} {s.exitDate?.slice(0, 4) ?? ""}</Badge>}</Td>
              <Td>{s.boarding ? <Badge tone="brand">boarder</Badge> : <span className="text-xs text-muted-foreground">day</span>}</Td>
              <Td className="text-right">
                <Link href={`/students/${s.id}`} className="text-primary">Open file</Link>
              </Td>
            </Tr>
          ))}
        </DataTable>
        </div>
      </>)}
      <Pagination page={page} count={Number(count)} />
      {isAdmin && count > 0 && !sp.search && (
        <>
          <SectionHead title="More" />
          <RowList>
            <Row href="/students/import" title="Import from Excel" sub="Add many children at once" />
            <Row href="/settings?s=classes" title="Classes" sub="Add, rename, and give each a room" />
            <Row href="/students?status=alumni" title="Past students" sub={`${tally("alumni")} finished school`} />
            <Row href="/settings/promotion" title="Close the year" sub="Move every class up" />
          </RowList>
        </>
      )}
    </div>
  );
}
