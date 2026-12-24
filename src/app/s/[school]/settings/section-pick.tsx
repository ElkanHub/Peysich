import { SECTIONS, SECTION_LABELS, type Section } from "@/core/academics";
import { SoftLink } from "@/ui/soft-link";
import { cn } from "@/lib/utils";

/** Preschool, Primary or JHS: which part of the school these settings are for. */
export function SectionPick({ section, href }: { section: Section; href: (s: Section) => string }) {
  return (
    <nav aria-label="Part of the school" className="mb-4 flex gap-2">
      {SECTIONS.map((s) => (
        <SoftLink key={s} href={href(s)} aria-current={s === section ? "true" : undefined}
          className={cn("inline-flex min-h-10 items-center rounded-full border px-4 text-[14.5px] font-medium", s === section ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
          {SECTION_LABELS[s]}
        </SoftLink>
      ))}
    </nav>
  );
}
