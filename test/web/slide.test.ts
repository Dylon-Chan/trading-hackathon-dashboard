import { describe, expect, it } from "vitest";
import { clamp, dragBounds, nearestStop, type Stop } from "../../src/web/ui/Slide";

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
