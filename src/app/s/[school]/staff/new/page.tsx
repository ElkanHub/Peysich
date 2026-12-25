import { redirect } from "next/navigation";

/** Adding staff is a side panel on the Staff page now; old links still land in it. */
export default async function AddStaff({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const { draft } = await searchParams;
  redirect(`/staff?open=${draft ? `draft-${draft}` : "new"}`);
}
