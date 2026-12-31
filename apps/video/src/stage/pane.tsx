import type { ReactNode } from "react";
import { mix } from "../theme";
import { SCREEN } from "./shared-screen";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const mixRect = (from: Rect, to: Rect, t: number): Rect => ({
  x: mix(from.x, to.x, t),
  y: mix(from.y, to.y, t),
  width: mix(from.width, to.width, t),
  height: mix(from.height, to.height, t),
});

/** Where a view looks: the point of the screen at its centre, and how close it is. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const mixCamera = (from: Camera, to: Camera, t: number): Camera => ({
  x: mix(from.x, to.x, t),
  y: mix(from.y, to.y, t),
  zoom: mix(from.zoom, to.zoom, t),
});

const within = (value: number, half: number, size: number): number =>
  half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, value));

/** A framed view of the screen. It never looks past the screen's own edges. */
export function Pane({
  rect,
  camera,
  label,
  labelOpacity = 1,
  opacity = 1,
  accent = false,
  children,
}: {
  rect: Rect;
  camera: Camera;
  label: string;
  labelOpacity?: number;
  opacity?: number;
  accent?: boolean;
  children: ReactNode;
}) {
  const x = within(camera.x, rect.width / 2 / camera.zoom, SCREEN.width);
  const y = within(camera.y, rect.height / 2 / camera.zoom, SCREEN.height);
  return (
    <div style={{ position: "absolute", left: rect.x, top: rect.y, opacity }}>
      <div
        style={{
          position: "absolute",
          left: 4,
          top: -66,
          fontSize: 42,
          fontWeight: 600,
          letterSpacing: "-0.01em",
          lineHeight: 1.2,
          whiteSpace: "nowrap",
          color: accent ? "var(--ring)" : "var(--foreground)",
          opacity: labelOpacity,
        }}
      >
        {label}
      </div>
      <div
        style={{
          position: "relative",
          width: rect.width,
          height: rect.height,
          borderRadius: 24,
          overflow: "hidden",
          boxShadow: `0 0 0 3px ${accent ? "var(--primary)" : "var(--border-strong)"}, 0 40px 90px rgba(0, 0, 0, 0.5)`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            transformOrigin: "0 0",
            transform: `translate(${rect.width / 2 - x * camera.zoom}px, ${rect.height / 2 - y * camera.zoom}px) scale(${camera.zoom})`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
