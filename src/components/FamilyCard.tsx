import { convertFileSrc } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, ChevronRight, SlidersHorizontal, Star } from "lucide-react";
import { cardSettings, describeAxes, parseVariation, variationCss } from "../lib/cardAxes";
import { memo, useEffect, useMemo, useState, type CSSProperties } from "react";
import { PillToggle } from "../design/primitives/PillToggle";
import { spring, springSnappy, springSoft, staggerDelay } from "../design/springs";
import { CloudMark, useCloudMatcher } from "./CloudMark";
import { AdobeMark, ManagedLock } from "./AdobeMark";
import { fitCase, useFontCss, useOwnText } from "../lib/fontLoader";
import { useInkPadding } from "../lib/inkFit";
import { useAxisInkPadding, useShownWidth } from "../lib/axisInk";
import { justDragged, startCardDrag } from "../lib/cardDrag";
import { openTagChipMenu } from "./TagColorPicker";
import { useMakerOf } from "./useMakers";
import { InlineSampleInput, editFromClick, useInlineEdit } from "./InlineSample";
import { makerKey } from "../lib/makers";
import { tagColor } from "../lib/tagColors";
import { spacedText, useEvenSpacing } from "../lib/opticalSpacing";
import { buildFamilyMenu } from "../lib/menus";
import { openContextMenu } from "../design/primitives/ContextMenu";
import { activeConflictsFor, conflictsFor, SIZES, useFontStore, type Family } from "../state/fontStore";
import { playStar } from "../lib/sound";
import { formatLabel, previewFace, previewText, styleGroups, type StyleGroup } from "../lib/familyState";
import { useT } from "../lib/i18n";
import { SelectBox } from "./SelectBox";

export function FormatBadge({
  formats,
  isVariable,
  max,
}: {
  formats: string[];
  isVariable: boolean;
  max?: number;
}) {
  const all = formatLabel(formats, formats.length);
  if (isVariable) {
    return (
      <span className="badge badge-variable" title={all}>
        VAR
      </span>
    );
  }
  const label = formatLabel(formats, max);
  const kinds = [...new Set(formats.map(badgeColorOf))];
  if (kinds.length > 1) {
    // More than one format: each format's own colour, side by side, with a short fade between.
    return (
      <span className="badge badge-multi" style={multiBadgeStyle(kinds)} title={all}>
        <span className="badge-multi-text">{label}</span>
      </span>
    );
  }
  return (
    <span className={`badge badge-${formats[0]}`} title={all}>
      {label}
    </span>
  );
}

/** The colour variable a format's badge uses. */
function badgeColorOf(format: string): string {
  if (format === "otf" || format === "ttf") return `var(--badge-${format})`;
  if (format === "woff" || format === "woff2") return "var(--badge-woff)";
  return "var(--text-tertiary)";
}

/** Gradient stops: each colour holds its share of the width, with a narrow fade (a tenth of the
 *  badge) where two meet. */
function multiBadgeStyle(colors: string[]): CSSProperties {
  const fade = 5;
  const stops = colors
    .map((c, i) => {
      const from = (i * 100) / colors.length;
      const to = ((i + 1) * 100) / colors.length;
      const a = i === 0 ? 0 : from + fade;
      const b = i === colors.length - 1 ? 100 : to - fade;
      return `${c} ${a}%, ${c} ${b}%`;
    })
    .join(", ");
  return { ["--badge-grad" as string]: `linear-gradient(90deg, ${stops})` };
}

function FacePreview({
  group,
  family,
  text,
  size,
  index,
  synthesize,
}: {
  group: StyleGroup;
  family: string;
  text: string;
  size: number;
  index: number;
  synthesize: boolean;
}) {
  const t = useT();
  const face = group.lead;
  const { fontFamily, failed } = useFontCss(face);
  const setStyleActive = useFontStore((s) => s.setStyleActive);
  const sampleSize = Math.min(size, 32);
  text = fitCase(fontFamily, text);
  // The card's own axis values ("Use on card"); a style drawn by weight keeps its weight.
  const cardAxes = useFontStore((s) => s.cardAxes[family]);
  const rowAxes = useMemo(() => {
    const set = cardSettings(face, cardAxes);
    if (set && synthesize) delete set.wght;
    return set && Object.keys(set).length > 0 ? set : null;
  }, [face, cardAxes, synthesize]);
  const axisInk = useAxisInkPadding(rowAxes ? face : null, rowAxes, text, sampleSize, 1.3);
  const plainInk = useInkPadding(
    fontFamily,
    text,
    sampleSize,
    1.3,
    face.italic,
    synthesize ? face.weight : undefined,
  );
  const ink = axisInk ?? plainInk;
  const evenOn = useFontStore((s) => s.evenSpacing);
  const spaced = useEvenSpacing(synthesize ? null : fontFamily, text, face.italic, evenOn);
  return (
    <motion.div
      className="face-row"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring, delay: staggerDelay(index) }}
    >
      <span className="face-style">{group.style}</span>
      <AnimatePresence mode="wait">
        {fontFamily ? (
          <motion.span
            key="real"
            className="face-sample"
            style={{
              ...ink,
              fontFamily,
              fontSize: sampleSize,
              fontStyle: face.italic ? "italic" : "normal",
              fontVariationSettings: variationCss(rowAxes),
              fontWeight: synthesize ? face.weight : undefined,
            }}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring}
          >
            {spacedText(spaced, text)}
          </motion.span>
        ) : failed ? (
          <span key="failed" className="face-sample face-failed">
            {t("card.previewUnavailable")}
          </span>
        ) : (
          <motion.span
            key="skeleton"
            className="skeleton face-skeleton"
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          />
        )}
      </AnimatePresence>
      <span className="face-formats">
        {group.formats.map((fmt) => (
          <span key={fmt} className={`face-fmt ${fmt === "woff" || fmt === "woff2" ? "face-fmt-web" : ""}`}>
            {fmt.toUpperCase()}
          </span>
        ))}
      </span>
      {group.deactivatable ? (
        <PillToggle
          on={group.active}
          mixed={group.partial}
          onChange={(on) => void setStyleActive(family, group.key, on)}
          label={t(group.active ? "style.deactivate" : "style.activate", { family, style: group.style })}
        />
      ) : group.webOnly ? (
        <span className="face-web" title={t("style.webOnlyHint")}>
          {t("style.webOnly")}
        </span>
      ) : null}
    </motion.div>
  );
}

export const FamilyCard = memo(function FamilyCard({ family }: { family: Family }) {
  const t = useT();
  const sampleText = useFontStore((s) => s.sampleText);
  const previewUppercase = useFontStore((s) => s.previewUppercase);
  const sizeIndex = useFontStore((s) => s.sizeIndex);
  const setFamilyActive = useFontStore((s) => s.setFamilyActive);
  const selectWith = useFontStore((s) => s.selectWith);
  const selected = useFontStore((s) => s.selection.includes(family.name));
  const favorite = useFontStore((s) => s.favorites.includes(family.name));
  const toggleFavorite = useFontStore((s) => s.toggleFavorite);
  const hasActiveConflict = useFontStore((s) => activeConflictsFor(s.fonts).has(family.name));
  // A variable and a static copy of the same style isn't a clash, and neither is a copy kept in
  // the cloud library beside this computer's own: neither gets a warning.
  const cloudMatch = useCloudMatcher();
  const hasDormantConflict = useFontStore((s) =>
    (conflictsFor(s.fonts).get(family.name) ?? []).some(
      (c) => !c.formats && c.paths.filter((p) => cloudMatch(p) !== "cloud").length > 1,
    ),
  );
  const cover = useFontStore((s) => s.covers[family.name]);
  const collections = useFontStore((s) => s.collections);
  const setNav = useFontStore((s) => s.setNav);
  const tagColors = useFontStore((s) => s.tagColors);
  const maker = useMakerOf()(family);
  const inCollections = useMemo(
    () =>
      Object.keys(collections)
        .filter((name) => collections[name]?.includes(family.name))
        .sort((a, b) => a.localeCompare(b)),
    [collections, family.name],
  );
  const expandAll = useFontStore((s) => s.expandStyles);
  const [expanded, setExpanded] = useState(expandAll);
  useEffect(() => setExpanded(expandAll), [expandAll]);

  const size = SIZES[sizeIndex];
  const previewWeight = useFontStore((s) => s.previewWeight);
  const { face: lead, variation } = useMemo(() => previewFace(family.faces, previewWeight), [family.faces, previewWeight]);
  const { fontFamily, failed } = useFontCss(lead);
  const text = useOwnText(fontFamily, lead, fitCase(fontFamily, previewText(sampleText, family.name, previewUppercase)));
  // Axis values saved for this family's card win over the toolbar's preview weight.
  const cardAxes = useFontStore((s) => s.cardAxes[family.name]);
  const leadAxes = useMemo(
    () => (cardAxes ? cardSettings(lead, cardAxes, parseVariation(variation)) : null),
    [lead, cardAxes, variation],
  );
  const leadVariation = leadAxes ? variationCss(leadAxes) : variation;
  const [previewBox, shownWidth] = useShownWidth<HTMLDivElement>();
  const axisInk = useAxisInkPadding(leadAxes ? lead : null, leadAxes, text, size, 1.15, shownWidth);
  const plainInk = useInkPadding(fontFamily, text, size, 1.15, lead.italic);
  const ink = axisInk ?? plainInk;
  const evenOn = useFontStore((s) => s.evenSpacing);
  const spaced = useEvenSpacing(fontFamily, text, lead.italic, evenOn);
  const editing = useInlineEdit((s) => s.family === family.name);
  const canExpand = family.styleCount > 1;
  const facePaths = useMemo(() => family.faces.map((f) => f.path), [family.faces]);
  const showStyles = expanded && canExpand;

  return (
    <motion.article
      className={`family-card ${selected ? "card-selected" : ""}`}
      data-family={family.name}
      tabIndex={0}
      role="button"
      aria-label={family.name}
      aria-pressed={selected}
      onPointerDown={(e) => startCardDrag(e, family.name)}
      onClick={(e) => {
        if (justDragged()) return;
        const st = useFontStore.getState();

        if (st.comparePicking) {
          st.togglePick(family.name);
          return;
        }
        const mode = e.ctrlKey || e.metaKey ? "toggle" : e.shiftKey ? "range" : "single";
        selectWith(family.name, mode, st.visibleOrder);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.target !== e.currentTarget) return;
        e.preventDefault();
        selectWith(family.name, "single", useFontStore.getState().visibleOrder);
      }}
      onContextMenu={(e) => openContextMenu(e, buildFamilyMenu(family))}
      whileHover={{ y: -1 }}
      transition={spring}
      layout="position"
    >
      <header className="card-head">
        <SelectBox family={family.name} />
        <FormatBadge formats={family.formats} isVariable={family.isVariable} />
        <span className="card-name">{family.name}</span>
        <CloudMark paths={facePaths} />
        {leadAxes && (
          <span
            className="card-axes-mark"
            role="img"
            title={t("card.axesMark", { values: describeAxes(leadAxes) })}
            aria-label={t("card.axesMark", { values: describeAxes(leadAxes) })}
          >
            <SlidersHorizontal size={11} strokeWidth={1.75} />
          </span>
        )}
        <AdobeMark faces={family.faces} onlyPartial />
        {canExpand && (
          <motion.button
            className="card-expand"
            aria-label={t(expanded ? "card.collapseStyles" : "card.expandStyles")}
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.94 }}
          >
            <motion.span
              className="chevron"
              animate={{ rotate: expanded ? 90 : 0 }}
              transition={springSnappy}
            >
              <ChevronRight size={13} strokeWidth={1.5} />
            </motion.span>
            <span className="tabular">
              {t("card.stylesCount", { count: family.styleCount })}
            </span>
          </motion.button>
        )}
        <span className="card-spacer" />
        {family.tags.length > 0 && (
          <span className="card-collections card-tags">
            {family.tags.slice(0, 2).map((tag) => (
              <button
                key={tag}
                className="collection-chip tag-chip"
                style={{ "--tag": tagColor(tag, tagColors) } as CSSProperties}
                title={tag}
                aria-label={t("card.openTag", { tag })}
                onClick={(e) => {
                  e.stopPropagation();
                  setNav({ kind: "tag", tag });
                }}
                onContextMenu={(e) => openTagChipMenu(e, tag)}
              >
                {tag}
              </button>
            ))}
            {family.tags.length > 2 && (
              <span className="collection-chip tag-chip collection-chip-more" title={family.tags.slice(2).join(", ")}>
                +{family.tags.length - 2}
              </span>
            )}
          </span>
        )}
        {inCollections.length > 0 && (
          <span className="card-collections">
            {inCollections.slice(0, 2).map((name) => (
              <button
                key={name}
                className="collection-chip"
                title={name}
                aria-label={t("card.openCollection", { name })}
                onClick={(e) => {
                  e.stopPropagation();
                  setNav({ kind: "collection", name });
                }}
              >
                {name}
              </button>
            ))}
            {inCollections.length > 2 && (
              <span className="collection-chip collection-chip-more" title={inCollections.slice(2).join(", ")}>
                +{inCollections.length - 2}
              </span>
            )}
          </span>
        )}
        {maker && (
          <button
            className="card-maker"
            title={t("card.openMaker", { name: maker.name })}
            aria-label={t("card.openMaker", { name: maker.name })}
            onClick={(e) => {
              e.stopPropagation();
              setNav({ kind: "maker", key: makerKey(maker.name), name: maker.name });
            }}
          >
            {maker.name}
          </button>
        )}
        {hasActiveConflict ? (
          <span
            className="conflict-badge"
            title=""
            aria-label={t("card.conflict")}
          >
            <AlertTriangle size={13} strokeWidth={1.5} />
          </span>
        ) : (
          hasDormantConflict && (
            <span
              className="conflict-badge conflict-badge-dormant"
              title=""
              aria-label={t("card.conflictResolved")}
            >
              <AlertTriangle size={13} strokeWidth={1.5} />
            </span>
          )
        )}
        <motion.button
          className={`star-btn ${favorite ? "star-on" : ""}`}
          aria-label={t(favorite ? "card.unfavorite" : "card.favorite", { name: family.name })}
          aria-pressed={favorite}
          onClick={(e) => {
            e.stopPropagation();
            playStar(!favorite);
            void toggleFavorite(family.name);
          }}
          whileTap={{ scale: 0.85 }}
        >
          <Star size={14} strokeWidth={1.5} />
        </motion.button>
        {family.deactivatable ? (
          <PillToggle
            on={family.active}
            mixed={family.partial}
            onChange={(on) => void setFamilyActive(family.name, on)}
            label={t(family.active ? "card.deactivate" : "card.activate", { name: family.name })}
          />
        ) : family.webOnly ? (
          <span className="face-web" title={t("style.webOnlyHint")}>
            {t("style.webOnly")}
          </span>
        ) : (
          <ManagedLock faces={family.faces} />
        )}
      </header>

      <AnimatePresence initial={false}>
        {!showStyles && (
          <motion.div
            key="preview"
            className="card-preview-wrap"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { ...springSnappy } }}
            transition={springSoft}
          >
            <div ref={previewBox} className={`card-preview ${cover ? "card-preview-cover" : ""}`} style={{ minHeight: size * 1.35 }}>
              {cover && (
                <img
                  className="card-cover-thumb"
                  src={convertFileSrc(cover)}
                  alt=""
                  draggable={false}
                  loading="lazy"
                  style={{ height: Math.max(44, Math.min(size * 1.35, 88)) }}
                  onError={(e) => (e.currentTarget.style.display = "none")}
                />
              )}
              <AnimatePresence mode="wait">
                {fontFamily && editing ? (
                  <InlineSampleInput
                    key="edit"
                    className="preview-text"
                    style={{ ...ink, fontFamily, fontSize: size, fontStyle: lead.italic ? "italic" : "normal", fontVariationSettings: leadVariation }}
                  />
                ) : fontFamily ? (
                  <motion.p
                    key="real"
                    className="preview-text"
                    style={{
                      ...ink,
                      fontFamily,
                      fontSize: size,
                      fontStyle: lead.italic ? "italic" : "normal",
                      fontVariationSettings: leadVariation,
                    }}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={spring}
                  >
                    <span
                      className="preview-edit"
                      title={t("card.editSample")}
                      onClick={(e) => {
                        if (!justDragged()) editFromClick(e, family.name);
                      }}
                    >
                      {spacedText(spaced, text)}
                    </span>
                  </motion.p>
                ) : failed ? (
                  <p key="failed" className="preview-text preview-failed">
                    {t("card.noPreview")}
                  </p>
                ) : (
                  <motion.span
                    key="skeleton"
                    className="skeleton preview-skeleton"
                    style={{ height: size * 1.1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  />
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {showStyles && (
          <motion.div
            className="card-styles"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: { ...springSnappy } }}
            transition={springSoft}
          >
            {styleGroups(family.faces).map((group, i) => (
              <FacePreview
                key={group.key}
                group={group}
                family={family.name}
                text={text}
                size={size}
                index={i}
                synthesize={family.faces.filter((f) => f.path === group.lead.path).length > 1}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
});
