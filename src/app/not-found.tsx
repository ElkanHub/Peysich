import Link from "next/link";
import { StateArt, btnCls } from "@/ui/kit";

/** Any address that leads nowhere: an old link, a typo, a page that moved. */
export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <StateArt name="not-found" width={264} className="mx-auto" />
      <h1 className="mt-2 text-lg font-semibold">This page isn’t here</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        The link may be old, or the page has moved. Nothing is wrong with your account.
      </p>
      <div className="mt-5 flex justify-center">
        <Link href="/" className={btnCls}>Go to the start</Link>
      </div>
    </div>
  );
}
