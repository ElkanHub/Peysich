/** How each mark looks and reads (letters: ui/day-strip.tsx). */
export const MARK: Record<string, { t: string; c: string; say: string }> = {
  P: { t: "✓", c: "text-success", say: "present" }, L: { t: "L", c: "bg-warning-soft font-semibold text-warning", say: "late" },
  A: { t: "A", c: "bg-danger-soft font-bold text-danger", say: "absent" }, "-": { t: "·", c: "text-faint", say: "not marked" },
  H: { t: "", c: "bg-muted", say: "no school" }, ".": { t: "", c: "", say: "" },
};
