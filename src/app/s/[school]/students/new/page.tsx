import { redirect } from "next/navigation";

/** Adding a child is a side panel on the Students page now; old links still land in it. */
export default async function AddStudent({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const { draft } = await searchParams;
  redirect(`/students?open=${draft ? `draft-${draft}` : "new"}`);
}
