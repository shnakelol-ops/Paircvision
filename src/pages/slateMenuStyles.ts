// Shared Tactical Slate menu styles (the Actions menu and its Player Tokens submenu). Moved out of
// TacticalPadLiteClean.tsx unchanged so the Tactical Player section can reuse the exact same look.
import type { CSSProperties } from "react";

export const ACTIONS_MENU_BUTTON_STYLE: CSSProperties = {
  borderRadius: "8px",
  border: "1px solid rgba(224, 236, 248, 0.28)",
  color: "rgba(255, 255, 255, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontWeight: 620,
  width: "100%",
  height: "30px",
  minWidth: 0,
  fontSize: "10px",
  letterSpacing: "0.2px",
  padding: "0 9px",
  cursor: "pointer",
  backdropFilter: "blur(12px)",
  WebkitBackdropFilter: "blur(12px)",
  textAlign: "left",
  background: "rgba(15, 24, 31, 0.82)",
  boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
};

export const TOKEN_STYLE_MENU_SECTION_STYLE: CSSProperties = {
  borderRadius: "8px",
  border: "1px solid rgba(224, 236, 248, 0.22)",
  background: "rgba(12, 21, 27, 0.76)",
  padding: "5px",
  display: "grid",
  gap: "4px",
};

export const TOKEN_STYLE_MENU_LABEL_STYLE: CSSProperties = {
  margin: 0,
  color: "rgba(220, 233, 246, 0.9)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "9px",
  fontWeight: 650,
  letterSpacing: "0.18px",
  textTransform: "uppercase",
};

export const TOKEN_STYLE_MENU_ROW_STYLE: CSSProperties = {
  display: "grid",
  gap: "3px",
};

export const TOKEN_STYLE_MENU_BUTTON_STYLE: CSSProperties = {
  borderRadius: "7px",
  border: "1px solid rgba(170, 196, 220, 0.3)",
  background: "rgba(15, 24, 31, 0.82)",
  color: "rgba(232, 241, 249, 0.95)",
  fontFamily: "Inter, system-ui, sans-serif",
  fontSize: "10px",
  fontWeight: 620,
  letterSpacing: "0.14px",
  height: "26px",
  width: "100%",
  cursor: "pointer",
  padding: "0 8px",
  textAlign: "left",
};

export const TOKEN_STYLE_MENU_BUTTON_ACTIVE_STYLE: CSSProperties = {
  ...TOKEN_STYLE_MENU_BUTTON_STYLE,
  border: "1px solid rgba(124, 255, 114, 0.5)",
  background: "rgba(124, 255, 114, 0.12)",
  color: "#f3fff1",
};

export const PLAYER_TOKENS_MENU_TRIGGER_STYLE: CSSProperties = {
  ...ACTIONS_MENU_BUTTON_STYLE,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  justifyContent: "center",
  gap: "2px",
  height: "38px",
  padding: "4px 9px",
};

export const PLAYER_TOKENS_MENU_TRIGGER_TITLE_ROW_STYLE: CSSProperties = {
  width: "100%",
  whiteSpace: "nowrap",
};

export const PLAYER_TOKENS_MENU_TRIGGER_CURRENT_STYLE: CSSProperties = {
  color: "rgba(200, 218, 232, 0.68)",
  fontWeight: 560,
  fontSize: "9px",
  letterSpacing: "0.14px",
};

export const PLAYER_TOKENS_SUBMENU_STYLE: CSSProperties = {
  borderRadius: "8px",
  border: "1px solid rgba(224, 236, 248, 0.22)",
  background: "rgba(12, 21, 27, 0.76)",
  padding: "6px",
  display: "grid",
  gap: "5px",
};

export const PLAYER_TOKENS_SUBMENU_DIVIDER_STYLE: CSSProperties = {
  height: "1px",
  background: "rgba(224, 236, 248, 0.16)",
  margin: "1px 0",
};
