import { AnimatePresence, motion } from "motion/react";
import { Sparkles, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { springSoft } from "../design/springs";
import { useFontStore } from "../state/fontStore";
import { useFocusTrap } from "../lib/useFocusTrap";
import { useT } from "../lib/i18n";
import { WHATS_NEW, dayLabel, unseenEntries, type WhatsNewEntry } from "../lib/whatsNew";

/** Entries grouped under one heading per day, newest first. */
function byDay(entries: readonly WhatsNewEntry[]): [string, string[]][] {
  const days = new Map<string, string[]>();
  for (const e of entries) days.set(e.date, [...(days.get(e.date) ?? []), ...e.items]);
  return [...days.entries()];
}

/** The What's new window: after an update, the changes since it was last seen; opened by hand
 *  (About, command palette), everything, with the unseen ones marked. */
export function WhatsNew() {
  const t = useT();
  const which = useFontStore((s) => s.whatsNew);
  const seen = useFontStore((s) => s.whatsNewSeen);
  const close = useFontStore((s) => s.closeWhatsNew);
  const open = which !== null;
  const trapRef = useFocusTrap<HTMLDivElement>(open);

  const unseen = useMemo(() => new Set(unseenEntries(seen).flatMap((e) => e.items)), [seen]);
  const days = useMemo(() => byDay(which === "all" ? WHATS_NEW : unseenEntries(seen)), [which, seen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="compare-backdrop settings-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={close}
        >
          <motion.div
            ref={trapRef}
            className="shortcuts-panel whatsnew-panel glass-e3"
            initial={{ y: 24, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 16, scale: 0.98, opacity: 0 }}
            transition={springSoft}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t("whatsNew.title")}
          >
            <header className="compare-head">
              <h2 className="compare-title">
                <Sparkles size={15} strokeWidth={1.5} /> {t("whatsNew.title")}
              </h2>
              <button className="detail-close" aria-label={t("whatsNew.close")} onClick={close}>
                <X size={15} strokeWidth={1.5} />
              </button>
            </header>
            <div className="shortcuts-body whatsnew-body">
              {days.map(([date, items]) => (
                <section key={date} className="shortcuts-section">
                  <h3 className="shortcuts-heading">{dayLabel(date)}</h3>
                  <ul className="whatsnew-list">
                    {items.map((item) => (
                      <li key={item} className="whatsnew-item">
                        {which === "all" && unseen.has(item) && <span className="whatsnew-new">{t("whatsNew.new")}</span>}
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="whatsnew-foot">
              <div className="repos-joined">
                {which === "unseen" && (
                  <button className="repos-btn" onClick={() => useFontStore.getState().openWhatsNew("all")}>
                    <span>{t("whatsNew.showAll")}</span>
                  </button>
                )}
                <button className="repos-btn repos-btn-primary" onClick={close}>
                  <span>{t("whatsNew.done")}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
