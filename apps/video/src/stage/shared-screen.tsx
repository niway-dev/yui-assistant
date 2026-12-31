import type { ReactNode } from "react";
import { PEOPLE, ROADMAP } from "../call";

/** The Mac's screen in points. Everything on it is laid out in these units and scaled by the camera. */
export const SCREEN = { width: 1600, height: 900 } as const;

const INK = "#1b1d24";
const LABELS = 250;
const WEEKS = 12;

/**
 * The document being shared and the people on the call. It is drawn here and is
 * no real product's layout: only Yui's surfaces are the product.
 */
export function SharedScreen({ children }: { children?: ReactNode }) {
  const week = (SCREEN.width - 80 - LABELS) / WEEKS;
  return (
    <div
      style={{
        position: "relative",
        width: SCREEN.width,
        height: SCREEN.height,
        background: "#eceef3",
        color: INK,
        overflow: "hidden",
      }}
    >
      <div
        style={{ position: "absolute", inset: "0 0 auto", height: 124, background: "#ffffff" }}
      />
      <div style={{ position: "absolute", left: 40, top: 34 }}>
        <div style={{ fontSize: 34, fontWeight: 650, letterSpacing: "-0.02em", lineHeight: 1.2 }}>
          {ROADMAP.title}
        </div>
        <div style={{ fontSize: 16, color: "#6b7080", marginTop: 4 }}>Shared with the team</div>
      </div>
      <div style={{ position: "absolute", left: 366, top: 24, display: "flex", gap: 10 }}>
        {PEOPLE.map((person) => (
          <div
            key={person.name}
            style={{
              width: 112,
              height: 76,
              borderRadius: 12,
              background: person.tone,
              color: "#ffffff",
              display: "grid",
              placeItems: "center",
              fontSize: 24,
              fontWeight: 600,
            }}
          >
            {person.initials}
          </div>
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          left: 40,
          right: 40,
          top: 160,
          bottom: 40,
          borderRadius: 16,
          background: "#ffffff",
          border: "1px solid #dfe2ea",
        }}
      >
        <div style={{ display: "flex", paddingLeft: LABELS, height: 56, alignItems: "center" }}>
          {ROADMAP.months.map((month) => (
            <div key={month} style={{ flex: 1, fontSize: 18, fontWeight: 600, color: "#9aa0ae" }}>
              {month}
            </div>
          ))}
        </div>
        {ROADMAP.rows.map((row) => (
          <div
            key={row.name}
            style={{
              position: "relative",
              height: 88,
              borderTop: "1px solid #eceef3",
              display: "flex",
              alignItems: "center",
              paddingLeft: 28,
              fontSize: 19,
              fontWeight: 500,
            }}
          >
            {row.name}
            <div
              style={{
                position: "absolute",
                left: LABELS + row.from * week,
                width: (row.to - row.from) * week - 8,
                height: 44,
                borderRadius: 10,
                background: row.tone,
              }}
            />
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}
