import { redirect } from "next/navigation";

/** This is a side panel on the child's page now; old links still land in it. */
export default async function Moved({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/students/${(await params).id}?open=emergency`);
}
