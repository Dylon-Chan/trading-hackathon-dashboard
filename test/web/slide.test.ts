import { describe, expect, it } from "vitest";
import { clamp, dragBounds, edgeRoles, nearestStop, type Stop } from "../../src/web/ui/Slide";

const stop = (key: string, x: number, width: number, disabled = false): Stop<string> => ({ key, box: { x, y: 0, width, height: 32 }, disabled });
const days = [stop("mon", 4, 60), stop("tue", 64, 60), stop("wed", 124, 60, true), stop("thu", 184, 60, true)];

describe("a dragged indicator", () => {
  it("drops on the nearest item", () => {
    expect(nearestStop(days, 40, 0, { width: 60, height: 32 })?.key).toBe("tue");
    expect(nearestStop(days, 30, 0, { width: 60, height: 32 })?.key).toBe("mon");
  });

  it("never drops on a disabled item", () => {
    expect(nearestStop(days, 190, 0, { width: 60, height: 32 })?.key).toBe("tue");
  });

  it("travels no further than the first and last items it can drop on", () => {
    expect(dragBounds(days)).toEqual({ minX: 4, maxX: 64, minY: 0, maxY: 0 });
    expect(clamp(500, 4, 64)).toBe(64);
    expect(clamp(-20, 4, 64)).toBe(4);
  });

  it("has nowhere to go when every item is disabled", () => {
    expect(dragBounds([stop("a", 0, 10, true)])).toBeNull();
    expect(nearestStop([stop("a", 0, 10, true)], 0, 0, { width: 10, height: 32 })).toBeNull();
  });
});

describe("an indicator on its way to another item", () => {
  const disc = (top: number) => ({ left: 0, top, right: 40, bottom: top + 40 });

  it("leads with the edge it travels toward, so it stretches along the path", () => {
    expect(edgeRoles(disc(0), disc(144))).toEqual({ left: "still", right: "still", top: "trail", bottom: "lead" });
    expect(edgeRoles(disc(144), disc(0))).toEqual({ left: "still", right: "still", top: "lead", bottom: "trail" });
  });

  it("moves only the edge that changes when it just resizes", () => {
    expect(edgeRoles({ left: 0, top: 0, right: 40, bottom: 32 }, { left: 0, top: 0, right: 75, bottom: 32 })).toEqual({ left: "still", top: "still", right: "lead", bottom: "still" });
  });
});
