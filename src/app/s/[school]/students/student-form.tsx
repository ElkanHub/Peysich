import { Field, inputCls } from "@/ui/kit";
import { SheetForm } from "@/ui/sheet";

export const RELATIONS = ["parent", "mother", "father", "grandparent", "aunt", "uncle", "sibling", "other"];
export const relationOptions = RELATIONS.map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>);

/** Add a child: five things and one Save. Everything else is on the child's page.
 *  `s` and `parent` are what the Admissions module already knows. */
export function StudentForm({ action, classes, s, parent }: {
  action: (f: FormData) => Promise<void>; classes: { id: string; name: string }[];
  s?: { firstName: string; lastName: string; sex: string | null; classId: string | null };
  parent?: { name: string; phone: string; relation: string };
}) {
  return (
    <SheetForm action={action} save="Save student">
      <Field label="First name"><input name="firstName" required defaultValue={s?.firstName} className={inputCls} /></Field>
      <Field label="Last name"><input name="lastName" required defaultValue={s?.lastName} className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Boy or girl">
          <select name="sex" required defaultValue={s?.sex ?? ""} className={inputCls}>
            <option value="">Choose</option>
            <option value="male">Boy</option>
            <option value="female">Girl</option>
          </select>
        </Field>
        <Field label="Class">
          <select name="classId" required defaultValue={s?.classId ?? ""} className={inputCls}>
            <option value="">Choose</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Parent's name"><input name="parentName" required defaultValue={parent?.name} className={inputCls} /></Field>
      <div className="grid grid-cols-[1fr_9rem] gap-3">
        <Field label="Parent's phone"><input name="parentPhone" required type="tel" placeholder="024 XXX XXXX" defaultValue={parent?.phone} className={inputCls} /></Field>
        <Field label="Who"><select name="relation" defaultValue={parent?.relation ?? "parent"} className={inputCls}>{relationOptions}</select></Field>
      </div>
      <p className="text-[14px] text-muted-foreground">
        If the phone is already on file, the same parent is used. This term&apos;s bill is made from the class fees, and the parent gets their login by SMS.
      </p>
    </SheetForm>
  );
}
