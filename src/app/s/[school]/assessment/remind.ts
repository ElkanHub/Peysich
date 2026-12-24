"use server";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { staffNudges } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { getStructure } from "@/core/academics";
import { withFlash } from "@/lib/flash";
import { uid } from "@/lib/utils";

/** "Remind the teacher" for a score sheet: a nudge on their Home and a message.
 *  No confirm (one person, small); the toast says who was told. */
export async function remindScoreTeacher(slug: string, from: "/" | "/assessment/matrix", f: FormData) {
  const back = from === "/" ? "/" : "/assessment/matrix"; // never whatever the browser says
  const { school, user } = await requireSchool(slug, ["admin"]);
  const classId = String(f.get("classId") ?? ""), subjectId = String(f.get("subjectId") ?? "");
  const S = await getStructure(school.id);
  const cls = S.classById.get(classId), sub = S.subjectById.get(subjectId);
  const t = cls && sub ? S.staffById.get(S.teacherFor(classId, subjectId) ?? "") : undefined;
  if (!cls || !sub || !t) redirect(withFlash(back, "Nobody teaches that subject yet. Choose a teacher under Staff, Who teaches what.", { error: true }));
  const { notify } = await import("@/messaging/notify");
  const { render, schoolUrl } = await import("@/messaging/render");
  const vars = { school: school.name, first: t.name.split(" ")[0], class: cls.name, subject: sub.name };
  await db.insert(staffNudges).values({
    id: uid(), schoolId: school.id, staffId: t.id, kind: "scores",
    refId: `${classId}:${subjectId}`, message: render("staff_nudge_scores", vars), sentBy: user.name,
  });
  await notify({
    school, to: { kind: "staff", id: t.id }, kind: "staff_nudge_scores", vars,
    url: `/assessment/${classId}/${subjectId}`, link: schoolUrl(slug, `/assessment/${classId}/${subjectId}`),
  });
  redirect(withFlash(back, `Reminder sent to ${t.name}.`, { art: "sent" }));
}
