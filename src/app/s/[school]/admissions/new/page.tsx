import { redirect } from "next/navigation";

/** A new application is a side panel on the Admissions page now; old links still land in it. */
export default function NewApplication() { redirect("/admissions?open=new"); }
