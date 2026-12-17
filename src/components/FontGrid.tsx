import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PillToggle } from "../design/primitives/PillToggle";
import { spring, springSnappy, staggerDelay } from "../design/springs";
import { useT } from "../lib/i18n";
import { groupRelated, rememberGroups, suffixOf, type Row } from "../lib/related";
import { FamilyCard } from "./FamilyCard";
import type { Family } from "../state/fontStore";
import { SIZES, useFontStore } from "../state/fontStore";

/** A family with the families related to it by name tucked under it. */
const RelatedGroup = memo(function RelatedGroup({
  base,
  members,
  stem,
  open,
  onToggle,
}: {
  base: Family;
  members: Family[];
  stem: string;
  open: boolean;
  onToggle: (name: string) => void;
}) {
  const t = useT();
  const setFamiliesActiveBulk = useFontStore((s) => s.setFamiliesActiveBulk);
  const switchable = [base, ...members].filter((f) => f.deactivatable);
  const allOn = switchable.length > 0 && switchable.every((f) => f.active);
  const someOn = switchable.some((f) => f.active || f.partial);
  const names = members.map((m) => suffixOf(m.name, stem)).join(", ");

  return (
    <div className={`family-group ${open ? "is-open" : ""}`}>
      <FamilyCard family={base} />
      <div className="group-bar">
        <button
          className="group-toggle"
          aria-expanded={open}
          aria-label={t(open ? "group.hide" : "group.show", { name: base.name })}
          onClick={() => onToggle(base.name)}
        >
          <motion.span className="chevron" animate={{ rotate: open ? 90 : 0 }} transition={springSnappy}>
            <ChevronRight size={13} strokeWidth={1.5} />
          </motion.span>
          <span className="group-count tabular">{t("group.count", { count: members.length })}</span>
          <span className="group-names" title={names}>
            {names}
          </span>
        </button>
        {switchable.length > 0 && (
          <PillToggle
            on={allOn}
            mixed={someOn}
            onChange={(on) => void setFamiliesActiveBulk(switchable.map((f) => f.name), on)}
            label={t(allOn ? "group.deactivateAll" : "group.activateAll", { name: base.name })}
          />
        )}
      </div>
      {open && (
        <div className="group-members">
          {members.map((m) => (
            <FamilyCard key={m.name} family={m} />
          ))}
        </div>
      )}
    </div>
  );
});

export function FontGrid({ families }: { families: Family[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const mountedAt = useRef(Date.now());
  const sizeIndex = useFontStore((s) => s.sizeIndex);
  const grouping = useFontStore((s) => s.groupRelated);
  const estimate = 120 + SIZES[sizeIndex] * 1.5;

  const groupLeads = useFontStore((s) => s.groupLeads);
  const rows = useMemo<Row<Family>[]>(() => {
    const out: Row<Family>[] = grouping
      ? groupRelated(families, {
          leads: new Set(groupLeads),
          italicOnly: (f) => f.faces.length > 0 && f.faces.every((face) => face.italic),
        })
      : families.map((family) => ({ kind: "one", family }));
    rememberGroups(out);
    return out;
  }, [families, grouping, groupLeads]);
  const rowName = (row: Row<Family>) => (row.kind === "one" ? row.family.name : row.base.name);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const toggleGroup = useCallback((name: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  }, []);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimate,
    overscan: 6,
    getItemKey: (i) => `${rows[i].kind}:${rowName(rows[i])}`,
  });

  const selectedFamily = useFontStore((s) => s.selectedFamily);
  useEffect(() => {
    if (!selectedFamily) return;
    const idx = rows.findIndex((r) =>
      r.kind === "one"
        ? r.family.name === selectedFamily
        : r.base.name === selectedFamily || r.members.some((m) => m.name === selectedFamily),
    );
    if (idx < 0) return;
    const row = rows[idx];
    if (row.kind === "group" && row.base.name !== selectedFamily) {
      // Selected with the keyboard or from elsewhere while tucked away: open its group. The
      // group is taller than the view more often than not, so leave the scrolling to the user.
      setOpenGroups((prev) => (prev.has(row.base.name) ? prev : new Set(prev).add(row.base.name)));
      const el = parentRef.current;
      const item = virtualizer.measurementsCache[idx];
      if (el && item && item.start < el.scrollTop + el.clientHeight && item.end > el.scrollTop) return;
      virtualizer.scrollToIndex(idx, { align: "start" });
      return;
    }
    const el = parentRef.current;
    const item = virtualizer.measurementsCache[idx];
    if (el && item && item.size > el.clientHeight) {
      const top = el.scrollTop;
      if (item.start < top + el.clientHeight && item.end > top) return;
      virtualizer.scrollToIndex(idx, { align: "start" });
      return;
    }
    virtualizer.scrollToIndex(idx, { align: "auto" });
  }, [selectedFamily]);

  const arriving = Date.now() - mountedAt.current < 1200;

  return (
    <div ref={parentRef} className="grid-scroll">
      <div
        className="grid-inner"
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="grid-row"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${item.start}px)`,
              }}
            >
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  ...spring,
                  delay: arriving ? staggerDelay(item.index) : 0,
                }}
              >
                {row.kind === "one" ? (
                  <FamilyCard family={row.family} />
                ) : (
                  <RelatedGroup
                    base={row.base}
                    members={row.members}
                    stem={row.stem}
                    open={openGroups.has(row.base.name)}
                    onToggle={toggleGroup}
                  />
                )}
              </motion.div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
