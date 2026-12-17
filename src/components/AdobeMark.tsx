import { Lock } from "lucide-react";
import { useMemo } from "react";
import { familyAdobe, type AdobeInfo } from "../lib/adobeFonts";
import { useT } from "../lib/i18n";

type Faces = readonly { adobe?: AdobeInfo | null }[];

/** A small "Adobe" pill after a family's name when its fonts come from Adobe Fonts (dimmed when
 *  only some of them do). `onlyPartial` is for places that already say so another way. */
export function AdobeMark({ faces, onlyPartial = false }: { faces: Faces; onlyPartial?: boolean }) {
  const t = useT();
  const state = useMemo(() => familyAdobe(faces), [faces]);
  if (!state || (onlyPartial && !state.partial)) return null;
  const label = t(state.partial ? "adobe.markPartial" : "adobe.mark");
  return (
    <span className={`adobe-mark ${state.partial ? "is-partial" : ""}`} title={label} aria-label={label} role="img">
      {t("adobe.short")}
    </span>
  );
}

/** What stands where a family's switch would be when something else does the switching: the
 *  operating system, or Creative Cloud for a family that is all Adobe Fonts. */
export function ManagedLock({ faces }: { faces: Faces }) {
  const t = useT();
  const state = useMemo(() => familyAdobe(faces), [faces]);
  const byAdobe = state !== null && !state.partial;
  const label = t(byAdobe ? "adobe.lock" : "card.osManaged");
  return (
    <span className={`card-os-lock ${byAdobe ? "card-adobe-lock" : ""}`} title={label} aria-label={label}>
      <Lock size={11} strokeWidth={1.75} />
      {t(byAdobe ? "adobe.short" : "card.osManagedShort")}
    </span>
  );
}
