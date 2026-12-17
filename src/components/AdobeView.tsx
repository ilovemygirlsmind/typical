import { ExternalLink, Laptop, MonitorSmartphone } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { adobeElsewhere, isAdobe } from "../lib/adobeFonts";
import { useT } from "../lib/i18n";
import { openAdobePage } from "../lib/menus";
import { useCloudStore } from "../state/cloudStore";
import { familiesFor, useFontStore } from "../state/fontStore";

/** The Adobe Fonts screen. Its first half is the ordinary library view (`children`) narrowed to
 *  the Adobe families on this computer. Its second half lists the Adobe families your other
 *  computers have and this one doesn't: names only, each with a way to its page on Adobe Fonts,
 *  which is where activating happens. The halves only show as tabs when there is a second half. */
export function AdobeView({ children }: { children: ReactNode }) {
  const t = useT();
  const fonts = useFontStore((s) => s.fonts);
  const tags = useFontStore((s) => s.tags);
  const lists = useCloudStore((s) => s.adobeLists);

  const families = familiesFor(fonts, tags);
  const hereCount = useMemo(
    () => [...families.values()].filter((f) => f.faces.some(isAdobe)).length,
    [families],
  );
  const elsewhere = useMemo(() => adobeElsewhere(lists, families.keys()), [lists, families]);

  const [tab, setTab] = useState<"here" | "elsewhere">("here");
  // With nothing from Adobe on this computer, the other computers' list is the screen.
  const shown = elsewhere.length === 0 ? "here" : hereCount === 0 ? "elsewhere" : tab;
  useEffect(() => {
    if (elsewhere.length === 0) setTab("here");
  }, [elsewhere.length]);

  if (elsewhere.length === 0) return <>{children}</>;

  return (
    <div className="adobe-view">
      <div className="adobe-view-head">
        <div className="repos-joined" role="tablist" aria-label={t("adobe.name")}>
          <button
            role="tab"
            aria-selected={shown === "here"}
            className={`repos-btn ${shown === "here" ? "repos-btn-primary" : ""}`}
            disabled={hereCount === 0}
            onClick={() => setTab("here")}
          >
            <Laptop size={13} strokeWidth={1.5} />
            <span>{t("adobe.tabHere", { count: hereCount })}</span>
          </button>
          <button
            role="tab"
            aria-selected={shown === "elsewhere"}
            className={`repos-btn ${shown === "elsewhere" ? "repos-btn-primary" : ""}`}
            onClick={() => setTab("elsewhere")}
          >
            <MonitorSmartphone size={13} strokeWidth={1.5} />
            <span>{t("adobe.tabElsewhere", { count: elsewhere.length })}</span>
          </button>
        </div>
        {shown === "elsewhere" && <p className="adobe-view-note">{t("adobe.elsewhereNote")}</p>}
      </div>
      {shown === "here" ? (
        <div className="adobe-view-body">{children}</div>
      ) : (
        <div className="adobe-elsewhere" role="list">
          {elsewhere.map((fam) => (
            <div key={fam.name} className="adobe-row" role="listitem">
              <div className="adobe-row-main">
                <span className="adobe-row-name" title={fam.name}>
                  {fam.name}
                </span>
                <span className="adobe-row-meta" title={fam.on.join(", ")}>
                  {t("adobe.stylesCount", { count: fam.styles })} · {t("adobe.activeOn", { where: fam.on.join(", ") })}
                </span>
              </div>
              <button
                className="repos-btn"
                onClick={() => void openAdobePage(fam.name, fam.url)}
                title={t("adobe.activateHint")}
              >
                <ExternalLink size={13} strokeWidth={1.5} />
                <span>{t("adobe.activate")}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
