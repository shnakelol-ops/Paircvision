import { useState } from "react";
import type { CSSProperties } from "react";
import {
  getFamiliesForSport,
  getFamilyTiles,
  getTileLabel,
  getFamilyLabel,
  getRestartOwnerLabel,
  getTileRowLabel,
  resolveTileRestartOwner,
} from "./pro-tagger-families";
import type { ProTaggerFamilyId } from "./pro-tagger-families";
import type { ProTaggerSport } from "./pro-tagger-session";
import { getShortTeamName } from "./pro-tagger-team-labels";

interface Props {
  sport: ProTaggerSport;
  awayTeamName: string;
  onTileTap: (familyId: ProTaggerFamilyId, tileLabel: string, teamSide: "FOR" | "OPP", restartOwner?: "FOR" | "OPP") => void;
}

export function ProTaggerFamilyGrid({ sport, awayTeamName, onTileTap }: Props) {
  const families = getFamiliesForSport(sport);
  // One owner value per hasOwnerToggle family (Kickout, 45/65, Sideline can
  // each have a different answer to "whose restart is this" in flight at
  // once) — keyed by family id, defaulting to "FOR" until first touched.
  const [restartOwnerByFamily, setRestartOwnerByFamily] = useState<Record<string, "FOR" | "OPP">>({});
  // Secondary (collapsed-by-default) families, e.g. Discipline, expand
  // in place on tap rather than always occupying primary-grid space.
  const [expandedSecondary, setExpandedSecondary] = useState<Set<string>>(new Set());

  // Short team name for the opposition-row label. Falls back to "Away" for
  // a blank name.
  const awayShortLabel = getShortTeamName(awayTeamName, "Away");

  function toggleSecondaryExpanded(familyId: string) {
    setExpandedSecondary((prev) => {
      const next = new Set(prev);
      if (next.has(familyId)) next.delete(familyId);
      else next.add(familyId);
      return next;
    });
  }

  return (
    <div style={S.scroll}>
      {families.map((family) => {
        const familyLabel = getFamilyLabel(family, sport);
        const hasOwnerToggle = family.hasOwnerToggle === true;
        const headings = family.rowHeadings;
        const restartOwner = restartOwnerByFamily[family.id] ?? "FOR";
        const setRestartOwner = (owner: "FOR" | "OPP") =>
          setRestartOwnerByFamily((prev) => ({ ...prev, [family.id]: owner }));

        const isSecondary = family.secondary === true;
        const isExpanded = !isSecondary || expandedSecondary.has(family.id);
        // Sport-filtered — a tile not valid for this sport (e.g. Mark or Sin
        // Bin in Camogie) is simply absent from the tile list, not shown disabled.
        const tiles = getFamilyTiles(family, sport);
        // Full-width layout: every tile in a row gets an equal share of the
        // card width. The column count is worked out from BOTH rows' labels,
        // so the home and opposition rows always produce identical tile
        // dimensions. Long labels (Turnover) or more than five tiles drop
        // to three columns so each label stays legible.
        const tileRowStyle = { ...S.tileRow, gridTemplateColumns: `repeat(${tileColumnCount(tiles, sport)}, minmax(0, 1fr))` };

        return (
          <div key={family.id} style={isSecondary ? S.secondaryCard : S.card}>
            {/* Family header */}
            <div
              style={{ ...S.cardHeader, ...(isSecondary ? S.secondaryCardHeader : {}) }}
              onClick={isSecondary ? () => toggleSecondaryExpanded(family.id) : undefined}
            >
              <span style={{ ...S.dot, background: family.colour }} />
              <span style={S.familyLabel}>{familyLabel}</span>
              {isSecondary && (
                <span style={S.secondaryChevron}>{isExpanded ? "▾" : "▸"}</span>
              )}

              {/* Restart ownership toggle — hasOwnerToggle families whose owner
                  isn't already implied by which row was tapped (Kickout only;
                  45/65 and Sideline derive it from the tapped side instead —
                  see ownerImplicitFromTappedSide). */}
              {hasOwnerToggle && !family.ownerImplicitFromTappedSide && isExpanded && (
                <div style={S.ownerToggle}>
                  <button
                    style={{ ...S.ownerBtn, ...(restartOwner === "FOR" ? S.ownerBtnActive : {}) }}
                    onClick={() => setRestartOwner("FOR")}
                  >
                    {getRestartOwnerLabel(sport, "FOR")}
                  </button>
                  <button
                    style={{ ...S.ownerBtn, ...(restartOwner === "OPP" ? S.ownerBtnActive : {}) }}
                    onClick={() => setRestartOwner("OPP")}
                  >
                    {getRestartOwnerLabel(sport, "OPP")}
                  </button>
                </div>
              )}
            </div>

            {isExpanded && (
              <>
                {/* FOR tile row — the filled family colour already reads as
                    "this team", so it carries no label unless the family names
                    its rows (Turnover: OUR TURNOVERS WON), in which case the
                    heading is grouped with the row exactly like the OPP row's. */}
                {(() => {
                  const forRow = (
                    <div style={tileRowStyle}>
                      {tiles.map((tile) => {
                        const label = getTileLabel(tile, sport);
                        const displayLabel = getTileRowLabel(tile, sport, "FOR");
                        return (
                          <button
                            key={label}
                            style={{
                              ...S.tile,
                              background: tile.colour ?? family.colour,
                              color: tile.textColour ?? family.textColour,
                            }}
                            onClick={() => onTileTap(family.id, label, "FOR", resolveTileRestartOwner(family, "FOR", restartOwner))}
                            aria-label={headings ? `${headings.for}: ${displayLabel}` : undefined}
                          >
                            {displayLabel}
                          </button>
                        );
                      })}
                    </div>
                  );
                  if (!headings) return forRow;
                  return (
                    <div style={S.oppGroup}>
                      <span style={{ ...S.oppTeamLabel, color: headings.forColour }}>{headings.for}</span>
                      {forRow}
                    </div>
                  );
                })()}

                {/* OPP minus row — a compact label (the opposition's name, or the
                    family's own OPP-row heading) sits on its own thin line
                    directly above the row (not inline with the tiles, so it
                    never competes with them for width and can't force a wrap). It
                    is grouped with its row in one flex child so it doesn't cost an
                    extra card-level gap. */}
                {family.hasMinus && (
                  <div style={S.oppGroup}>
                    {headings ? (
                      <span style={{ ...S.oppTeamLabel, color: headings.oppColour }}>{headings.opp}</span>
                    ) : (
                      <span style={S.oppTeamLabel} title={awayShortLabel}>{awayShortLabel}</span>
                    )}
                    <div style={tileRowStyle}>
                      {tiles.map((tile) => {
                        const label = getTileLabel(tile, sport);
                        // Display-only row label. The tap always sends the original
                        // `label` — the stored tile value/tag is never affected.
                        const displayLabel = getTileRowLabel(tile, sport, "OPP");
                        return (
                          <button
                            key={label}
                            style={{
                              ...S.minusTile,
                              ...(tile.colour
                                ? { borderColor: tile.colour, color: tile.colour }
                                : {}),
                            }}
                            onClick={() => onTileTap(family.id, label, "OPP", resolveTileRestartOwner(family, "OPP", restartOwner))}
                            aria-label={headings ? `${headings.opp}: ${displayLabel}` : `Opposition ${familyLabel} ${label}`}
                          >
                            {displayLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Labels longer than this share a row three-up rather than five-up.
const LONG_LABEL_CHARS = 9;
const MAX_COLUMNS = 5;

function tileColumnCount(tiles: ReturnType<typeof getFamilyTiles>, sport: ProTaggerSport): number {
  const n = Math.max(1, tiles.length);
  const longest = Math.max(
    0,
    ...tiles.flatMap((t) => [getTileRowLabel(t, sport, "FOR").length, getTileRowLabel(t, sport, "OPP").length]),
  );
  if (n > MAX_COLUMNS || longest > LONG_LABEL_CHARS) return Math.min(3, n);
  return n;
}

// Ergonomic sizing (sideline use: cold hands, wet screens, one thumb).
// Every event tile — home and opposition, every family — is the same
// height. V2: 50px (from 60px) balances thumb-sized targets against the
// scrolling a full match needs.
const TILE_HEIGHT = 50;
const TILE_RADIUS = 12;
// Horizontal spacing between neighbouring tiles (unchanged from V1).
const TILE_GAP = 5;
// Vertical spacing between wrapped tile rows (Turnover's 3 + 2 layout).
const TILE_ROW_GAP = 4;

const S: Record<string, CSSProperties> = {
  // Single column on phones; two columns of cards once there is room
  // (tablets / landscape). Cards keep their reading order left→right.
  scroll: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    padding: "4px 6px 12px",
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))",
    alignContent: "start",
    alignItems: "start",
    gap: 6,
  },
  card: {
    background: "#161b22",
    border: "1px solid #21262d",
    borderRadius: 14,
    padding: "5px 6px 6px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minWidth: 0,
    // Tile labels size against the card width (cqi units).
    containerType: "inline-size",
  },
  // Rare, low-frequency families (Discipline) — visually quieter than the
  // core cards so they never compete with scoring/turnover/restart tiles.
  secondaryCard: {
    background: "#161b22",
    border: "1px dashed #30363d",
    borderRadius: 14,
    padding: "5px 6px 6px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    minWidth: 0,
    // Tile labels size against the card width (cqi units).
    containerType: "inline-size",
    opacity: 0.82,
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 0,
    minHeight: 18,
  },
  // The whole header row is the tap target for expanding Discipline.
  secondaryCardHeader: {
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
    minHeight: 44,
  },
  secondaryChevron: {
    fontSize: 16,
    color: "#8b949e",
    marginLeft: "auto",
    padding: "0 6px",
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    flexShrink: 0,
  },
  familyLabel: {
    fontSize: 13,
    fontWeight: 800,
    color: "#c9d1d9",
    letterSpacing: "0.06em",
    textTransform: "uppercase" as const,
  },
  ownerToggle: {
    display: "flex",
    gap: 6,
    marginLeft: "auto",
  },
  ownerBtn: {
    background: "transparent",
    border: "2px solid #30363d",
    borderRadius: 10,
    color: "#8b949e",
    fontSize: 14,
    fontWeight: 800,
    letterSpacing: "0.04em",
    minHeight: 44,
    minWidth: 84,
    padding: "0 12px",
    cursor: "pointer",
    outline: "none",
    WebkitTapHighlightColor: "transparent",
    touchAction: "manipulation",
    whiteSpace: "nowrap" as const,
  },
  ownerBtnActive: {
    borderColor: "#9333ea",
    color: "#e9d5ff",
    background: "rgba(147,51,234,0.28)",
  },
  // Opposition row group — a one-line team-name label plus its tile row,
  // bundled as a single flex child of `card` so the label doesn't consume an
  // extra card-level gap slot. The label sits on its own line (full row
  // width available to it) instead of competing with the tiles for space.
  // Supplements the colour/minus-sign distinction on the row below it,
  // doesn't replace it.
  oppGroup: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  oppTeamLabel: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.04em",
    textTransform: "uppercase" as const,
    color: "#f87171",
    lineHeight: "1.1",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  // Equal-width columns across the full card width (gridTemplateColumns is
  // set per family from tileColumnCount).
  tileRow: {
    display: "grid",
    columnGap: TILE_GAP,
    rowGap: TILE_ROW_GAP,
  },
  tile: {
    border: "2px solid transparent",
    borderRadius: TILE_RADIUS,
    fontSize: "clamp(12px, 3.9cqi, 17px)",
    letterSpacing: "-0.01em",
    fontWeight: 800,
    height: TILE_HEIGHT,
    overflow: "hidden",
    minWidth: 0,
    padding: "2px 2px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "normal" as const,
    overflowWrap: "normal" as const,
    textAlign: "center" as const,
    lineHeight: "1.1",
    WebkitTapHighlightColor: "transparent",
    touchAction: "manipulation",
    boxSizing: "border-box" as const,
    boxShadow: "0 2px 6px rgba(0,0,0,0.28)",
  },
  // Same footprint as `tile` (identical home/opposition dimensions); the
  // outline-only treatment is what marks the opposition row.
  minusTile: {
    background: "#0d1117",
    border: "2px solid #f87171",
    borderRadius: TILE_RADIUS,
    fontSize: "clamp(12px, 3.9cqi, 17px)",
    letterSpacing: "-0.01em",
    fontWeight: 800,
    color: "#f0f6fc",
    height: TILE_HEIGHT,
    overflow: "hidden",
    minWidth: 0,
    padding: "2px 2px",
    cursor: "pointer",
    outline: "none",
    whiteSpace: "normal" as const,
    overflowWrap: "normal" as const,
    textAlign: "center" as const,
    lineHeight: "1.1",
    WebkitTapHighlightColor: "transparent",
    touchAction: "manipulation",
    boxSizing: "border-box" as const,
  },
};
