// One collapsible row of the Tactical Slate Actions menu: the same trigger look as the Player Tokens / Surface entries
// (see slateMenuStyles.ts) with a heading, the current value beneath it and a down / up chevron. Presentation only.
import type { CSSProperties, ReactNode } from "react";
import {
  PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_STYLE,
  PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE,
} from "./slateMenuStyles";

const DROPDOWN_TRIGGER_STYLE: CSSProperties = {
  ...PLAYER_TOKENS_MENU_TRIGGER_STYLE,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
  height: "auto",
  minHeight: 38,
  touchAction: "manipulation",
};
const DROPDOWN_TEXT_STYLE: CSSProperties = { display: "grid", gap: 2, minWidth: 0, textAlign: "left" };
// On the narrow landscape popout (128px) the heading and current value wrap rather than truncate.
const WRAP: CSSProperties = { whiteSpace: "normal", overflowWrap: "anywhere" };
/** The open options sit directly under their trigger: no extra border or box, just a little breathing room. */
export const SLATE_MENU_DROPDOWN_BODY_STYLE: CSSProperties = { display: "grid", gap: 3, padding: "4px 0 2px" };

/** Heroicons (MIT) chevron-down / chevron-up, outline, in currentColor (the icon family Slate already uses). */
export function SlateMenuChevron({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-chevron={open ? "up" : "down"} style={{ flex: "none", opacity: 0.8 }}>
      <path d={open ? "m4.5 15.75 7.5-7.5 7.5 7.5" : "m19.5 8.25-7.5 7.5-7.5-7.5"} />
    </svg>
  );
}

export function SlateMenuDropdown({
  title, current, open, onToggle, children, dataAction, testId,
}: {
  title: string;
  /** The current value, shown beneath the heading. */
  current: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  dataAction?: string;
  testId?: string;
}) {
  return (
    <div style={{ display: "grid" }} data-testid={testId}>
      <button type="button" className="control-button" style={DROPDOWN_TRIGGER_STYLE} aria-expanded={open} data-action={dataAction} onClick={onToggle}>
        <span style={DROPDOWN_TEXT_STYLE}>
          <span style={{ ...PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE, ...WRAP }}>{title}</span>
          <span style={{ ...PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE, ...WRAP }}>Current: {current}</span>
        </span>
        <SlateMenuChevron open={open} />
      </button>
      {open ? <div style={SLATE_MENU_DROPDOWN_BODY_STYLE}>{children}</div> : null}
    </div>
  );
}
