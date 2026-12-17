import { AnimatePresence, motion } from "motion/react";
import {
  ALargeSmall,
  ArrowUpDown,
  Check,
  CheckCheck,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  Columns2,
  Filter,
  StretchHorizontal,
  GitBranch,
  Group,
  LayoutGrid,
  List,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { springSnappy, springSoft } from "../design/springs";
import { familiesFor, SIZES, useFontStore, type SortMode } from "../state/fontStore";
import { makerKey } from "../lib/makers";
import { PREVIEW_WEIGHTS } from "../lib/familyState";
import { useMakerOf } from "./useMakers";
import { useCloudStore } from "../state/cloudStore";
import type { Classification, FontFormat } from "../lib/ipc";
import { useLocalePref, useT, type TKey } from "../lib/i18n";

const SORT_MODES = ["name", "styles", "size", "glyphs"] as const satisfies readonly SortMode[];

const SORT_KEYS: Record<SortMode, TKey> = {
  name: "sort.name",
  styles: "sort.styles",
  size: "sort.size",
  glyphs: "sort.glyphs",
};

const FORMAT_FILTERS = ["otf", "ttf", "woff", "woff2"] as const;

const FEATURE_FILTERS = ["swsh", "salt", "dlig", "smcp", "onum", "frac"] as const;
const MAKERS_SHOWN = 10;
const SOURCE_FILTERS = ["all", "system", "user", "adobe", "cloud", "repo", "local"] as const;
/** Only offered while cloud sync is on: without it nothing is synced. */
const SYNC_FILTERS: readonly string[] = ["cloud", "repo", "local"];

function SortMenu() {
  const t = useT();
  const sort = useFontStore((s) => s.sort);
  const setSort = useFontStore((s) => s.setSort);
  const [open, setOpen] = useState(false);

  return (
    <div className="sort-wrap" data-tour="sort">
      <motion.button
        className={`sort-btn ${open ? "sort-open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t(SORT_KEYS[sort])}
        title={t(SORT_KEYS[sort])}
        whileTap={{ scale: 0.96 }}
      >
        <ArrowUpDown size={13} strokeWidth={1.5} />
        <span className="topbar-label">{t(SORT_KEYS[sort])}</span>
      </motion.button>
      <AnimatePresence>
        {open && (
          <>
            <div className="menu-backdrop" onClick={() => setOpen(false)} />
            <motion.ul
              className="sort-menu glass-e3"
              role="listbox"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.13 } }}
              transition={springSnappy}
            >
              {SORT_MODES.map((mode) => (
                <li key={mode}>
                  <button
                    role="option"
                    aria-selected={sort === mode}
                    className={sort === mode ? "sort-item sort-active" : "sort-item"}
                    onClick={() => {
                      setSort(mode);
                      setOpen(false);
                    }}
                  >
                    <span>{t(SORT_KEYS[mode])}</span>
                    {sort === mode && <Check size={13} strokeWidth={2} />}
                  </button>
                </li>
              ))}
            </motion.ul>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

const CLASS_FILTERS = [
  "serif",
  "sans",
  "mono",
  "display",
  "script",
] as const satisfies readonly Classification[];

const SCRIPT_FILTERS = [
  "latin",
  "cyrillic",
  "greek",
  "arabic",
  "hebrew",
  "devanagari",
  "thai",
  "cjk",
  "korean",
  "vietnamese",
] as const;

/** Each style's tile shows "Ag" in a typeface of that kind, so the choice reads at a glance. */
const CLASS_SAMPLE_FONTS: Record<(typeof CLASS_FILTERS)[number], string> = {
  serif: 'Georgia, "Times New Roman", serif',
  sans: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
  mono: 'Consolas, "SF Mono", Menlo, monospace',
  display: 'Impact, Haettenschweiler, "Arial Black", sans-serif',
  script: '"Segoe Script", "Snell Roundhand", "Brush Script MT", cursive',
};

const WEIGHT_NAMES: Record<number, TKey> = {
  100: "weight.thin",
  300: "weight.light",
  400: "weight.regular",
  500: "weight.medium",
  700: "weight.bold",
  900: "weight.black",
};

/** The weight previews are shown in: one button in the text tools, opening a row of weights. */
function WeightMenu() {
  const t = useT();
  const weight = useFontStore((s) => s.previewWeight);
  const setWeight = useFontStore((s) => s.setPreviewWeight);
  const [open, setOpen] = useState(false);
  const current = weight ?? 400;
  const label = t("top.previewWeight", { weight: t(WEIGHT_NAMES[current] ?? "weight.regular") });

  return (
    <>
      <button
        className={`text-tool weight-tool ${weight !== null ? "text-tool-on" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ fontWeight: current }}>Aa</span>
      </button>
      <AnimatePresence>
        {open && (
          <>
            <div className="menu-backdrop" onClick={() => setOpen(false)} />
            <motion.div
              className="sort-menu style-menu weight-menu glass-e3"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.13 } }}
              transition={springSnappy}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
            >
              <div className="style-menu-head">
                <span className="filter-heading">{t("top.previewWeightTitle")}</span>
              </div>
              <div className="style-tiles" role="radiogroup" aria-label={t("top.previewWeightTitle")}>
                {PREVIEW_WEIGHTS.map((w) => {
                  const on = current === w;
                  return (
                    <button
                      key={w}
                      role="radio"
                      aria-checked={on}
                      className={`style-tile ${on ? "is-on" : ""}`}
                      onClick={() => {
                        setWeight(w);
                        setOpen(false);
                      }}
                    >
                      <span className="style-tile-sample" style={{ fontWeight: w }} aria-hidden="true">
                        Ag
                      </span>
                      <span className="style-tile-name">{t(WEIGHT_NAMES[w])}</span>
                      <span className="style-tile-count tabular">{w}</span>
                    </button>
                  );
                })}
              </div>
              <p className="weight-menu-note">{t("top.previewWeightNote")}</p>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

function StyleMenu() {
  const t = useT();
  const classFilter = useFontStore((s) => s.classFilter);
  const toggleClassFilter = useFontStore((s) => s.toggleClassFilter);
  const fonts = useFontStore((s) => s.fonts);
  const tagMap = useFontStore((s) => s.tags);
  const [open, setOpen] = useState(false);
  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    if (!open) return out;
    for (const fam of familiesFor(fonts, tagMap).values()) out[fam.classification] = (out[fam.classification] ?? 0) + 1;
    return out;
  }, [open, fonts, tagMap]);
  const label = classFilter.length === 1 ? t(`class.${classFilter[0]}`) : t("filter.classification");

  return (
    <div className="sort-wrap" data-tour="style">
      <motion.button
        className={`sort-btn ${open ? "sort-open" : ""} ${classFilter.length > 0 ? "filter-live" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        title={label}
        whileTap={{ scale: 0.96 }}
      >
        <ALargeSmall size={14} strokeWidth={1.5} />
        {classFilter.length > 0 && <span className="filter-count tabular">{classFilter.length}</span>}
      </motion.button>
      <AnimatePresence>
        {open && (
          <>
            <div className="menu-backdrop" onClick={() => setOpen(false)} />
            <motion.div
              className="sort-menu style-menu glass-e3"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.13 } }}
              transition={springSnappy}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
            >
              <div className="style-menu-head">
                <span className="filter-heading">{t("filter.classification")}</span>
                {classFilter.length > 0 && (
                  <button className="filter-clear" onClick={() => classFilter.forEach((c) => toggleClassFilter(c))}>
                    {t("filter.clearAll")}
                  </button>
                )}
              </div>
              <div className="style-tiles" role="group" aria-label={t("filter.classification")}>
                {CLASS_FILTERS.map((c) => {
                  const on = classFilter.includes(c);
                  return (
                    <button
                      key={c}
                      className={`style-tile ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      onClick={() => toggleClassFilter(c)}
                    >
                      <span className="style-tile-sample" style={{ fontFamily: CLASS_SAMPLE_FONTS[c] }} aria-hidden="true">
                        Ag
                      </span>
                      <span className="style-tile-name">{t(`class.${c}`)}</span>
                      <span className="style-tile-count tabular">{counts[c] ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

interface FilterOption {
  id: string;
  label: string;
  /** Shown before the label, like the format badge on a font card. */
  badge?: ReactNode;
  /** Shown after the label, like the cloud or OS mark on a font card. */
  mark?: ReactNode;
  /** A number shown at the right edge, like how many fonts it finds. */
  count?: number;
  /** A row that changes the menu rather than filtering (e.g. "Show all"). */
  more?: boolean;
  /** More words the filter search should find this option by. */
  keywords?: string;
  on: boolean;
  toggle: () => void;
}

interface FilterGroup {
  id: string;
  heading: string;
  /** Folded away at the bottom until opened (or searched, or in use). */
  collapsible?: boolean;
  options: FilterOption[];
}

function FilterMenu() {
  const t = useT();
  const scriptFilter = useFontStore((s) => s.scriptFilter);
  const toggleScriptFilter = useFontStore((s) => s.toggleScriptFilter);
  const variableOnly = useFontStore((s) => s.variableOnly);
  const setVariableOnly = useFontStore((s) => s.setVariableOnly);
  const toggleableOnly = useFontStore((s) => s.toggleableOnly);
  const setToggleableOnly = useFontStore((s) => s.setToggleableOnly);
  const formatFilter = useFontStore((s) => s.formatFilter);
  const toggleFormat = useFontStore((s) => s.toggleFormat);
  const featureFilter = useFontStore((s) => s.featureFilter);
  const toggleFeature = useFontStore((s) => s.toggleFeature);
  const sourceFilter = useFontStore((s) => s.sourceFilter);
  const setSourceFilter = useFontStore((s) => s.setSourceFilter);
  const syncOn = useCloudStore((s) => Boolean(s.info?.enabled));
  const adobeOn = useFontStore((s) => s.settings.adobeFontsEnabled);
  const makerFilter = useFontStore((s) => s.makerFilter);
  const toggleMakerFilter = useFontStore((s) => s.toggleMakerFilter);
  const fonts = useFontStore((s) => s.fonts);
  const tagMap = useFontStore((s) => s.tags);
  const makerOf = useMakerOf();
  // Every maker in the library, most fonts first; "no maker" last, so the gaps are findable.
  const makerOptions = useMemo(() => {
    const byKey = new Map<string, { key: string; name: string; count: number; repoOnly: boolean }>();
    for (const fam of familiesFor(fonts, tagMap).values()) {
      const m = makerOf(fam);
      const key = m ? makerKey(m.name) : "";
      const entry = byKey.get(key);
      if (entry) {
        entry.count++;
        if (m && m.from !== "repo") entry.repoOnly = false;
      } else byKey.set(key, { key, name: m?.name ?? "", count: 1, repoOnly: m?.from === "repo" });
    }
    return [...byKey.values()].sort(
      (a, b) => Number(a.key === "") - Number(b.key === "") || b.count - a.count || a.name.localeCompare(b.name),
    );
  }, [fonts, tagMap, makerOf]);
  const charFilter = useFontStore((s) => s.charFilter);
  const charSearching = useFontStore((s) => s.charSearching);
  const setCharFilter = useFontStore((s) => s.setCharFilter);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const activeCount =
    scriptFilter.length +
    formatFilter.length +
    featureFilter.length +
    (sourceFilter !== "all" ? 1 : 0) +
    (charFilter ? 1 : 0) +
    (variableOnly ? 1 : 0) +
    (toggleableOnly ? 1 : 0) +
    makerFilter.length;

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(-1);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const groups: FilterGroup[] = [
    {
      id: "show",
      heading: t("filter.show"),
      options: SOURCE_FILTERS.filter(
        (src) => (syncOn || !SYNC_FILTERS.includes(src)) && (adobeOn || src !== "adobe"),
      ).map((src) => ({
        id: `src-${src}`,
        label: t(`source.${src}`),
        mark:
          src === "cloud" ? (
            <span className="cloud-mark" aria-hidden="true"><Cloud size={12} strokeWidth={2} /></span>
          ) : src === "repo" ? (
            <span className="cloud-mark" aria-hidden="true"><GitBranch size={12} strokeWidth={2} /></span>
          ) : src === "system" ? (
            <span className="card-os-lock" aria-hidden="true"><Lock size={11} strokeWidth={1.75} />{t("card.osManagedShort")}</span>
          ) : src === "adobe" ? (
            <span className="adobe-mark" aria-hidden="true">{t("adobe.short")}</span>
          ) : undefined,
        on: sourceFilter === src,
        toggle: () => setSourceFilter(src),
      })),
    },
    {
      id: "format",
      heading: t("filter.fileFormat"),
      options: FORMAT_FILTERS.map((fmt) => ({
        id: `fmt-${fmt}`,
        label: t(`formatName.${fmt}`),
        keywords: `${fmt} ${t(`format.${fmt}`)}`,
        badge: <span className={`badge badge-${fmt}`}>{fmt.toUpperCase()}</span>,
        on: formatFilter.includes(fmt),
        toggle: () => toggleFormat(fmt as FontFormat),
      })).concat({
        id: "variable",
        label: t("formatName.variable"),
        keywords: t("filter.variableOnly"),
        badge: <span className="badge badge-variable">VAR</span>,
        on: variableOnly,
        toggle: () => setVariableOnly(!variableOnly),
      }),
    },
    {
      id: "feature",
      heading: t("filter.typography"),
      options: FEATURE_FILTERS.map((tag) => ({
        id: `feat-${tag}`,
        label: t(`feat.${tag}`),
        on: featureFilter.includes(tag),
        toggle: () => toggleFeature(tag),
      })),
    },
    {
      id: "more",
      heading: "",
      options: [
        {
          id: "toggleable",
          label: t("filter.toggleableOnly"),
          on: toggleableOnly,
          toggle: () => setToggleableOnly(!toggleableOnly),
        },
      ],
    },
    {
      id: "maker",
      heading: t("filter.madeBy"),
      collapsible: true,
      // The ten with most fonts, plus any in use; the rest behind "Show all" (search finds them all).
      options: (() => {
        const all = makerOptions.map(({ key, name, count, repoOnly }): FilterOption => ({
          id: `maker-${key || "none"}`,
          label: key ? name : t("filter.noMaker"),
          count,
          mark: repoOnly ? (
            <span className="filter-opt-hint" title={t("filter.makerFromRepo")}>
              <GitBranch size={11} strokeWidth={1.75} />
            </span>
          ) : undefined,
          on: makerFilter.includes(key),
          toggle: () => toggleMakerFilter(key),
        }));
        if (query.trim() || openGroups.includes("maker-all") || all.length <= MAKERS_SHOWN + 1) return all;
        const shown = all.filter((o, i) => i < MAKERS_SHOWN || o.on);
        return [
          ...shown,
          {
            id: "maker-more",
            label: t("filter.showAllMakers", { count: all.length }),
            more: true,
            on: false,
            toggle: () => setOpenGroups((cur) => [...cur, "maker-all"]),
          },
        ];
      })(),
    },
    {
      id: "script",
      heading: t("filter.languageSupport"),
      collapsible: true,
      options: SCRIPT_FILTERS.map((sc) => ({
        id: `script-${sc}`,
        label: t(`script.${sc}`),
        on: scriptFilter.includes(sc),
        toggle: () => toggleScriptFilter(sc),
      })),
    },
  ];

  const needle = query.trim().toLocaleLowerCase();
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle);
  const visible = needle
    ? groups
        .map((g) => ({
          ...g,
          options: g.heading && matches(g.heading) ? g.options : g.options.filter((o) => matches(o.label) || (o.keywords !== undefined && matches(o.keywords))),
        }))
        .filter((g) => g.options.length > 0)
    : groups;
  const shown = visible.map((g) =>
    g.collapsible && !needle && !openGroups.includes(g.id) && !g.options.some((o) => o.on) ? { ...g, options: [], folded: true } : { ...g, folded: false },
  );
  const head = shown.filter((g) => !g.collapsible);
  const tail = shown.filter((g) => g.collapsible);
  const flat = [...head, ...tail].flatMap((g) => g.options);
  const showChar = !needle || matches(t("filter.containsChar"));

  useEffect(() => {
    setActive(needle && flat.length > 0 ? 0 : -1);
  }, [needle]);

  useEffect(() => {
    if (active < 0 || !listRef.current) return;
    listRef.current
      .querySelector<HTMLElement>(`[data-opt-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(flat.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      flat[active]?.toggle();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (query) setQuery("");
      else setOpen(false);
    }
  };

  let index = 0;

  return (
    <div className="sort-wrap" data-tour="filter">
      <motion.button
        className={`sort-btn ${open ? "sort-open" : ""} ${activeCount > 0 ? "filter-live" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("filter.aria")}
        whileTap={{ scale: 0.96 }}
      >
        <Filter size={13} strokeWidth={1.5} />
        {activeCount > 0 && <span className="filter-count tabular">{activeCount}</span>}
      </motion.button>
      <AnimatePresence>
        {open && (
          <>
            <div className="menu-backdrop" onClick={() => setOpen(false)} />
            <motion.div
              className="sort-menu filter-menu glass-e3"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.13 } }}
              transition={springSnappy}
              onKeyDown={onKeyDown}
            >
              <div className="filter-search">
                <Search size={13} strokeWidth={1.6} />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("filter.searchPlaceholder")}
                  aria-label={t("filter.searchAria")}
                  aria-controls="filter-options"
                  aria-activedescendant={active >= 0 ? `filter-opt-${flat[active]?.id}` : undefined}
                  spellCheck={false}
                />
                {activeCount > 0 && !query && (
                  <button className="filter-clear" onClick={() => useFontStore.getState().clearFilters()}>
                    {t("filter.clearAll")}
                  </button>
                )}
              </div>
              <ul id="filter-options" ref={listRef} className="filter-list" role="listbox" aria-multiselectable>
                {head.map((g, gi) => (
                  <li key={g.id} role="none" className="filter-group">
                    {gi > 0 && <div className="sort-sep" role="none" />}
                    {g.heading && <div className="filter-heading">{g.heading}</div>}
                    <ul role="group" aria-label={g.heading || undefined}>
                      {g.options.map((o) => {
                        const at = index++;
                        return (
                          <li key={o.id}>
                            <button
                              id={`filter-opt-${o.id}`}
                              role="option"
                              aria-selected={o.on}
                              data-opt-index={at}
                              tabIndex={-1}
                              className={`sort-item ${o.on ? "sort-active" : ""} ${o.more ? "filter-more" : ""} ${at === active ? "is-active" : ""}`}
                              onMouseMove={() => active !== at && setActive(at)}
                              onClick={o.toggle}
                            >
                              <span className="filter-opt-label">
                                {o.badge && <span className="filter-opt-badge">{o.badge}</span>}
                                <span className="filter-opt-text">{o.label}</span>
                                {o.mark}
                              </span>
                              {o.count !== undefined && <span className="filter-opt-count tabular">{o.count}</span>}
                              {o.on && <Check size={13} strokeWidth={2} />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
                {showChar && (
                  <li role="none" className="filter-group">
                    <div className="sort-sep" role="none" />
                    <div className="filter-heading">{t("filter.containsChar")}</div>
                    <div className="filter-charrow">
                      <input
                        className="filter-charinput"
                        value={charFilter}
                        maxLength={2}
                        spellCheck={false}
                        placeholder={t("filter.containsCharPlaceholder")}
                        aria-label={t("filter.containsChar")}
                        onChange={(e) => setCharFilter(e.target.value)}
                      />
                      <span className="filter-charnote">
                        {charSearching
                          ? t("filter.containsCharSearching")
                          : charFilter
                            ? `U+${charFilter.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`
                            : t("filter.containsCharHint")}
                      </span>
                      {charFilter && (
                        <button
                          className="search-clear"
                          onClick={() => setCharFilter("")}
                          aria-label={t("filter.containsCharClear")}
                        >
                          <X size={13} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  </li>
                )}
                {tail.map((g) => (
                  <li key={g.id} role="none" className="filter-group">
                    <div className="sort-sep" role="none" />
                    <button
                      className="filter-heading filter-heading-toggle"
                      aria-expanded={!g.folded}
                      disabled={Boolean(needle)}
                      onClick={() =>
                        setOpenGroups((cur) => (cur.includes(g.id) ? cur.filter((x) => x !== g.id) : [...cur, g.id]))
                      }
                    >
                      <ChevronRight size={12} strokeWidth={2} className={`filter-heading-chevron ${g.folded ? "" : "is-open"}`} />
                      {g.heading}
                    </button>
                    <ul role="group" aria-label={g.heading || undefined}>
                      {g.options.map((o) => {
                        const at = index++;
                        return (
                          <li key={o.id}>
                            <button
                              id={`filter-opt-${o.id}`}
                              role="option"
                              aria-selected={o.on}
                              data-opt-index={at}
                              tabIndex={-1}
                              className={`sort-item ${o.on ? "sort-active" : ""} ${o.more ? "filter-more" : ""} ${at === active ? "is-active" : ""}`}
                              onMouseMove={() => active !== at && setActive(at)}
                              onClick={o.toggle}
                            >
                              <span className="filter-opt-label">
                                {o.badge && <span className="filter-opt-badge">{o.badge}</span>}
                                <span className="filter-opt-text">{o.label}</span>
                                {o.mark}
                              </span>
                              {o.count !== undefined && <span className="filter-opt-count tabular">{o.count}</span>}
                              {o.on && <Check size={13} strokeWidth={2} />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
                {visible.length === 0 && !showChar && (
                  <li role="none" className="filter-empty">
                    {t("filter.noMatch", { query: query.trim() })}
                  </li>
                )}
              </ul>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function RescanButton() {
  const t = useT();
  const rescan = useFontStore((s) => s.rescan);
  const scanning = useFontStore((s) => s.phase === "scanning");
  return (
    <motion.button
      className="rescan-btn"
      data-tour="rescan"
      aria-label={t("top.rescan")}
      disabled={scanning}
      onClick={() => void rescan()}
      whileTap={{ scale: 0.94 }}
    >
      <motion.span
        className="rescan-icon"
        animate={scanning ? { rotate: 360 } : { rotate: 0 }}
        transition={
          scanning
            ? { duration: 1.2, repeat: Infinity, ease: "linear" }
            : { duration: 0.2 }
        }
      >
        <RefreshCw size={14} strokeWidth={1.5} />
      </motion.span>
    </motion.button>
  );
}

function ExpandStylesButton() {
  const t = useT();
  const on = useFontStore((s) => s.expandStyles);
  const setExpandStyles = useFontStore((s) => s.setExpandStyles);
  const label = t(on ? "top.collapseStyles" : "top.expandStyles");
  return (
    <motion.button
      className={`rescan-btn ${on ? "expand-on" : ""}`}
      data-tour="expand"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={() => setExpandStyles(!on)}
      whileTap={{ scale: 0.94 }}
    >
      {on ? <ChevronsDownUp size={14} strokeWidth={1.5} /> : <ChevronsUpDown size={14} strokeWidth={1.5} />}
    </motion.button>
  );
}

function GroupRelatedButton() {
  const t = useT();
  const on = useFontStore((s) => s.groupRelated);
  const setGroupRelated = useFontStore((s) => s.setGroupRelated);
  const label = t(on ? "top.ungroupRelated" : "top.groupRelated");
  return (
    <motion.button
      className={`rescan-btn ${on ? "expand-on" : ""}`}
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={() => setGroupRelated(!on)}
      whileTap={{ scale: 0.94 }}
    >
      <Group size={14} strokeWidth={1.5} />
    </motion.button>
  );
}

function SelectAllButton() {
  const t = useT();
  const total = useFontStore((s) => s.visibleOrder.length);
  const all = useFontStore((s) => {
    if (s.visibleOrder.length === 0 || s.selection.length < s.visibleOrder.length) return false;
    const chosen = new Set(s.selection);
    return s.visibleOrder.every((f) => chosen.has(f));
  });
  const label = all ? t("sel.clear") : t("sel.selectAllCount", { count: total });
  return (
    <motion.button
      className={`rescan-btn ${all ? "expand-on" : ""}`}
      data-tour="select-all"
      aria-label={label}
      aria-pressed={all}
      title={label}
      disabled={total === 0}
      onClick={() => {
        const st = useFontStore.getState();
        if (all) st.select(null);
        else st.selectAll();
      }}
      whileTap={{ scale: 0.94 }}
    >
      <CheckCheck size={14} strokeWidth={1.5} />
    </motion.button>
  );
}

function CompareButton() {
  const t = useT();
  const selection = useFontStore((s) => s.selection);
  const picking = useFontStore((s) => s.comparePicking);
  const openCompare = useFontStore((s) => s.openCompare);
  const setComparePicking = useFontStore((s) => s.setComparePicking);
  const armed = selection.length >= 2;
  return (
    <motion.button
      data-tour="compare"
      className={`compare-btn ${armed ? "compare-armed" : picking ? "compare-picking" : ""}`}
      aria-label={
        armed
          ? t("compare.ariaArmed", { count: Math.min(selection.length, 4) })
          : picking
            ? t("compare.ariaCancelPicking")
            : t("compare.ariaIdle")
      }
      onClick={() => {
        if (armed) openCompare(selection);
        else setComparePicking(!picking);
      }}
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.96 }}
    >
      <Columns2 size={14} strokeWidth={1.5} />
      <span className="topbar-label">
        {armed
          ? t("compare.buttonCount", { count: Math.min(selection.length, 4) })
          : picking
            ? t("compare.picking", { count: selection.length })
            : t("compare.button")}
      </span>
    </motion.button>
  );
}

export function TopBar() {
  const t = useT();
  const sampleText = useFontStore((s) => s.sampleText);
  const setSampleText = useFontStore((s) => s.setSampleText);
  const previewUppercase = useFontStore((s) => s.previewUppercase);
  const evenSpacing = useFontStore((s) => s.evenSpacing);
  const setEvenSpacing = useFontStore((s) => s.setEvenSpacing);
  const setPreviewUppercase = useFontStore((s) => s.setPreviewUppercase);
  const sizeIndex = useFontStore((s) => s.sizeIndex);
  const setSizeIndex = useFontStore((s) => s.setSizeIndex);
  const viewMode = useFontStore((s) => s.viewMode);
  const setViewMode = useFontStore((s) => s.setViewMode);
  const search = useFontStore((s) => s.search);
  const setSearch = useFontStore((s) => s.setSearch);
  const listing = useFontStore(
    (s) => !["trash", "about", "online", "repos"].includes(s.nav.kind) && s.viewMode !== "waterfall",
  );

  const fill = (sizeIndex / (SIZES.length - 1)) * 100;

  const barRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const localePref = useLocalePref();
  const [fit, setFit] = useState({ wide: 980, stacked: 680 });
  useEffect(() => setFit({ wide: 980, stacked: 680 }), [localePref]);
  const stacked = width < 920;
  const compact = stacked ? width < fit.stacked : width < fit.wide;
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el || compact || !Number.isFinite(width)) return;
    // scrollWidth alone misses controls that have only spilled into the bar's own right padding,
    // so also check where the last control ends.
    const last = el.lastElementChild;
    const pad = parseFloat(getComputedStyle(el).paddingRight) || 0;
    const spills =
      el.scrollWidth > el.clientWidth + 1 ||
      (last !== null && last.getBoundingClientRect().right > el.getBoundingClientRect().right - pad + 1);
    if (!spills) return;
    setFit((f) =>
      stacked ? { ...f, stacked: Math.max(f.stacked, width + 1) } : { ...f, wide: Math.max(f.wide, width + 1) },
    );
  });

  return (
    <motion.header
      ref={barRef}
      className={`topbar ${stacked ? "topbar-stacked" : ""} ${compact ? "topbar-compact" : ""}`}
      initial={{ y: -32, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ ...springSoft, delay: 0.06 }}
    >
      <div className="topbar-field topbar-search" data-tour="search">
        <Search size={14} strokeWidth={1.5} className="field-icon" />
        <input
          id="global-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("top.searchPlaceholder")}
          aria-label={t("top.searchAria")}
          spellCheck={false}
        />
        {search.length > 0 && (
          <button
            className="search-clear"
            onClick={() => setSearch("")}
            aria-label={t("top.searchClear")}
          >
            <X size={13} strokeWidth={2} />
          </button>
        )}
      </div>

      {/* The sample text is typed straight into any preview (double-click it); these set how
          previews show it, and bring the default sentence back once it has been changed. */}
      <div className="text-tools" data-tour="sample" role="group" aria-label={t("top.sampleAria")}>
        <button
          className={`text-tool ${previewUppercase ? "text-tool-on" : ""}`}
          aria-label={t("top.uppercase")}
          aria-pressed={previewUppercase}
          title={t("top.uppercase")}
          onClick={() => setPreviewUppercase(!previewUppercase)}
        >
          AA
        </button>
        <button
          className={`text-tool ${evenSpacing ? "text-tool-on" : ""}`}
          aria-label={t("top.evenSpacing")}
          aria-pressed={evenSpacing}
          title={t("top.evenSpacingHint")}
          onClick={() => setEvenSpacing(!evenSpacing)}
        >
          AV
        </button>
        <WeightMenu />
        {sampleText !== t("preview.defaultSample") && (
          <button
            className="text-tool"
            onClick={() => setSampleText(t("preview.defaultSample"))}
            aria-label={t("top.resetSample")}
            title={t("top.resetSample")}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {stacked && <span className="topbar-break" aria-hidden="true" />}

      <div className="topbar-size" data-tour="size" style={{ "--fill": `${fill}%` } as CSSProperties}>
        <input
          type="range"
          min={0}
          max={SIZES.length - 1}
          step={1}
          value={sizeIndex}
          onChange={(e) => setSizeIndex(Number(e.target.value))}
          aria-label={t("top.sizeAria")}
        />
        <span className="size-value tabular">{SIZES[sizeIndex]}</span>
      </div>

      <StyleMenu />
      <FilterMenu />

      <SortMenu />

      <CompareButton />

      <RescanButton />

      {listing && <SelectAllButton />}

      {viewMode === "grid" && <GroupRelatedButton />}

      {viewMode === "grid" && <ExpandStylesButton />}

      <div className="view-toggle" data-tour="views" role="tablist" aria-label={t("top.viewMode")}>
        {(["grid", "list", "cards"] as const).map((mode) => (
          <motion.button
            key={mode}
            role="tab"
            aria-label={t(mode === "grid" ? "palette.viewCards" : mode === "list" ? "palette.viewList" : "palette.viewGrid")}
            title={t(mode === "grid" ? "palette.viewCards" : mode === "list" ? "palette.viewList" : "palette.viewGrid")}
            aria-selected={viewMode === mode}
            className={`view-btn ${viewMode === mode ? "view-btn-active" : ""}`}
            onClick={() => setViewMode(mode)}
            whileTap={{ scale: 0.94 }}
          >
            {mode === "grid" ? (
              <StretchHorizontal size={15} strokeWidth={1.5} />
            ) : mode === "list" ? (
              <List size={15} strokeWidth={1.5} />
            ) : (
              <LayoutGrid size={15} strokeWidth={1.5} />
            )}
          </motion.button>
        ))}
      </div>
    </motion.header>
  );
}
