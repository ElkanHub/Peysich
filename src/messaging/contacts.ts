"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { contactChannels, guardians, staff } from "@/db/schema";
import { requireSchool } from "@/core/school-context";
import { withFlash } from "@/lib/flash";

type Owner = "guardian" | "staff";
/** Bound arguments can be forged: only ever go back to a page of this app. */
const safe = (back: string) => back.startsWith("/") && !back.startsWith("//") ? back : "/";

/** Stop Telegram messages for a record (the chat can be linked again any time). */
export async function unlinkTelegram(slug: string, ownerKind: Owner, ownerId: string, back: string) {
  back = safe(back); ownerKind = ownerKind === "guardian" ? "guardian" : "staff";
  const { school, user } = await requireSchool(slug);
  const table = ownerKind === "guardian" ? guardians : staff;
  const [who] = await db.select({ userId: table.userId }).from(table)
    .where(and(eq(table.id, ownerId), eq(table.schoolId, school.id)));
  if (!who || (!["admin", "platform_admin"].includes(user.role) && who.userId !== user.id)) redirect(back);
  await db.update(contactChannels).set({ telegramChatId: null, linkedAt: null })
    .where(and(eq(contactChannels.ownerKind, ownerKind), eq(contactChannels.ownerId, ownerId)));
  revalidatePath(back);
  redirect(withFlash(back, "Telegram unlinked."));
}
