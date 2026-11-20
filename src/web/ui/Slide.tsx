import { animate, m, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { SPRING, useReducedMotion } from "../motion";

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Stop<Key extends string> {
  readonly key: Key;
  readonly box: Box;
  readonly disabled: boolean;
}

/** A press becomes a drag once the pointer has travelled this far, so a click on the selected item stays a click. */
export const DRAG_START_PX = 4;

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** Where a dragged indicator may sit: no further than the first and last items it can be dropped on. */
export function dragBounds<Key extends string>(stops: readonly Stop<Key>[]): { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number } | null {
  const open = stops.filter((stop) => !stop.disabled);
  if (open.length === 0) return null;
  const xs = open.map((stop) => stop.box.x);
  const ys = open.map((stop) => stop.box.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** The item a drop at `x`, `y` (the indicator's top left) selects: the nearest one that is not disabled. */
export function nearestStop<Key extends string>(stops: readonly Stop<Key>[], x: number, y: number, size: Pick<Box, "width" | "height">): Stop<Key> | null {
  const cx = x + size.width / 2;
  const cy = y + size.height / 2;
  let best: Stop<Key> | null = null;
  let bestDistance = Infinity;
  for (const stop of stops) {
    if (stop.disabled) continue;
    const distance = Math.hypot(stop.box.x + stop.box.width / 2 - cx, stop.box.y + stop.box.height / 2 - cy);
    if (distance < bestDistance) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
}

function readStops<Key extends string>(track: HTMLElement): Stop<Key>[] {
  return [...track.querySelectorAll<HTMLElement>("[data-slide]")].map((node) => ({
    key: node.dataset["slide"] as Key,
    box: { x: node.offsetLeft, y: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight },
    disabled: node.matches(":disabled, [aria-disabled='true']"),
  }));
}

export interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type Lead = "lead" | "trail" | "still";

/**
 * Which edges lead a move from `from` to `to`. The edge on the side it travels toward leads and the far edge
 * trails, so the indicator stretches along its path and gathers itself in on arrival. An edge that does not move is still.
 */
export function edgeRoles(from: Edges, to: Edges): Readonly<Record<keyof Edges, Lead>> {
  const role = (forward: boolean, delta: number): Lead => (delta === 0 ? "still" : forward ? "lead" : "trail");
  const dx = to.left + to.right - (from.left + from.right);
  const dy = to.top + to.bottom - (from.top + from.bottom);
  return {
    left: role(dx < 0, to.left - from.left),
    right: role(dx > 0, to.right - from.right),
    top: role(dy < 0, to.top - from.top),
    bottom: role(dy > 0, to.bottom - from.bottom),
  };
}

function edgesOf(box: Box): Edges {
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

interface Press {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly fromX: number;
  readonly fromY: number;
}

export interface Slide<Key extends string, Track extends HTMLElement> {
  /** The item the indicator is on: the one under a drag, otherwise the selected one. Colour the label from this. */
  readonly lit: Key;
  readonly dragging: boolean;
  readonly indicator: ReactNode;
  readonly handlers: {
    readonly onPointerDown: (event: PointerEvent<Track>) => void;
    readonly onPointerMove: (event: PointerEvent<Track>) => void;
    readonly onPointerUp: (event: PointerEvent<Track>) => void;
    readonly onPointerCancel: (event: PointerEvent<Track>) => void;
    readonly onClickCapture: (event: MouseEvent<Track>) => void;
  };
}

/**
 * One indicator for a group of items. It springs to the selected item, and the reader can drag it from that
 * item and drop it on another. Mark each item `data-slide={key}` inside the track, which must be positioned
 * and carry the returned handlers.
 */
export function useSlide<Key extends string, Track extends HTMLElement>(track: RefObject<Track | null>, active: Key, onPick: (key: Key) => void, className: string): Slide<Key, Track> {
  const reduced = useReducedMotion();
  const left = useMotionValue(0);
  const top = useMotionValue(0);
  const right = useMotionValue(0);
  const bottom = useMotionValue(0);
  const width = useTransform(() => right.get() - left.get());
  const height = useTransform(() => bottom.get() - top.get());
  const edges: Readonly<Record<keyof Edges, MotionValue<number>>> = { left, top, right, bottom };
  const placed = useRef(false);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  const [over, setOver] = useState<Key | null>(null);

  const settle = (box: Box, jump: boolean): void => {
    const to = edgesOf(box);
    const roles = edgeRoles({ left: left.get(), top: top.get(), right: right.get(), bottom: bottom.get() }, to);
    for (const name of ["left", "top", "right", "bottom"] as const) {
      const value = edges[name];
      if (jump) {
        value.stop();
        value.set(to[name]);
      } else if (roles[name] !== "still") animate(value, to[name], roles[name] === "lead" ? SPRING.snappy : SPRING.soft);
    }
  };

  const place = (jump: boolean): void => {
    const node = track.current;
    if (node === null || press.current !== null) return;
    const stop = readStops<Key>(node).find((entry) => entry.key === active);
    if (stop === undefined) return;
    settle(stop.box, jump || !placed.current);
    placed.current = true;
  };

  /** The resize observer outlives selection changes, so it calls whichever `place` is current. */
  const latest = useRef(place);
  useLayoutEffect(() => {
    latest.current = place;
  });

  useLayoutEffect(() => {
    place(reduced);
    // `place` reads the current item boxes each time, so only the selection and the motion setting restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reduced]);

  // Set up once. Reconnecting on every selection would fire the observer's first report and cut the glide short.
  useEffect(() => {
    const node = track.current;
    if (node === null) return undefined;
    const observer = new ResizeObserver(() => {
      latest.current(true);
    });
    observer.observe(node);
    for (const item of node.querySelectorAll("[data-slide]")) observer.observe(item);
    return () => {
      observer.disconnect();
    };
  }, [track]);

  const release = (event: PointerEvent<Track>): Key | null => {
    const held = press.current;
    press.current = null;
    if (held === null || held.pointerId !== event.pointerId) return null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const picked = over;
    setOver(null);
    return picked;
  };

  return {
    lit: over ?? active,
    dragging: over !== null,
    indicator: <m.span className={className} style={{ position: "absolute", top: 0, left: 0, x: left, y: top, width, height }} aria-hidden="true" />,
    handlers: {
      onPointerDown: (event) => {
        if (event.button !== 0 || !(event.target instanceof Element)) return;
        const item = event.target.closest<HTMLElement>("[data-slide]");
        if (item === null || item.dataset["slide"] !== active) return;
        dragged.current = false;
        press.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, fromX: left.get(), fromY: top.get() };
      },
      onPointerMove: (event) => {
        const held = press.current;
        if (held === null || held.pointerId !== event.pointerId) return;
        const dx = event.clientX - held.startX;
        const dy = event.clientY - held.startY;
        if (over === null && Math.hypot(dx, dy) < DRAG_START_PX) return;
        const stops = readStops<Key>(event.currentTarget);
        const bounds = dragBounds(stops);
        if (bounds === null) return;
        if (over === null) {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragged.current = true;
        }
        const size = { width: width.get(), height: height.get() };
        const at = { x: clamp(held.fromX + dx, bounds.minX, bounds.maxX), y: clamp(held.fromY + dy, bounds.minY, bounds.maxY) };
        for (const value of [left, top, right, bottom]) value.stop();
        left.set(at.x);
        top.set(at.y);
        right.set(at.x + size.width);
        bottom.set(at.y + size.height);
        const nearest = nearestStop(stops, at.x, at.y, size);
        if (nearest !== null && nearest.key !== over) setOver(nearest.key);
      },
      onPointerUp: (event) => {
        const picked = release(event);
        if (picked === null) return;
        if (picked === active) place(reduced);
        else onPick(picked);
      },
      onPointerCancel: (event) => {
        if (release(event) !== null) place(reduced);
      },
      onClickCapture: (event) => {
        if (!dragged.current) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
