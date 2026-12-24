"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { routes, routeStudents } from "@/db/schema";
import { requireModule } from "@/core/school-context";
import { findChild } from "@/core/find-child";
import { withFlash } from "@/lib/flash";
import { uid } from "@/lib/utils";

export async function addRoute(slug: string, f: FormData) {
  const { school } = await requireModule(slug, "transport", ["admin"]);
  await db.insert(routes).values({
    id: uid(), schoolId: school.id, name: String(f.get("name")),
    driverName: String(f.get("driverName") || "") || null,
    driverPhone: String(f.get("driverPhone") || "") || null,
  });
  revalidatePath(`/transport`);
  redirect(`/transport?flash=saved`);
}

export async function assignToRoute(slug: string, routeId: string, f: FormData) {
  const { school } = await requireModule(slug, "transport", ["admin"]);
  const s = await findChild(school.id, f.get("child"));
  if ("error" in s) redirect(withFlash("/transport", s.error, { error: true }));
  const [r] = await db.select({ name: routes.name }).from(routes).where(and(eq(routes.id, routeId), eq(routes.schoolId, school.id)));
  if (!r) redirect(withFlash("/transport", "That route is no longer here.", { error: true }));
  // the fee run counts these rows: the same child twice on a route would be wrong
  const on = await db.$count(routeStudents, and(eq(routeStudents.routeId, routeId), eq(routeStudents.studentId, s.id)));
  if (on) redirect(withFlash("/transport", `${s.name} is already on the ${r.name} bus.`));
  await db.insert(routeStudents).values({ routeId, studentId: s.id, schoolId: school.id });
  revalidatePath(`/transport`);
  redirect(withFlash("/transport", `${s.name} is on the ${r.name} bus.`));
}
