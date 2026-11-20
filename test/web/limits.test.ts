import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LimitGauge } from "../../src/contract/dashboard";
import { RingGauge, formatLimitValue } from "../../src/web/charts/RingGauge";

const version = { commit: "50726f53eec12a8c70db6516928f2fe3b556089a", committedAt: 1_794_885_843_000 } as LimitGauge["limitsVersion"];

function gauge(overrides: Partial<LimitGauge>): LimitGauge {
  return {
    id: "largest-position",
    limitsVersion: version,
    unit: "ratio-of-equity",
    usage: 0,
    peak: 0.097,
    sense: "at-most",
    bounds: [{ owner: "design", nominal: 0.15, value: 0.15 }],
    status: "ok",
    ...overrides,
  };
}

const render = (value: LimitGauge, atRest: boolean): string => renderToStaticMarkup(createElement(RingGauge, { gauge: value, atRest }));
const arcOf = (markup: string): string | null => {
  const tag = /<circle[^>]*class="[^"]*arc[^"]*"[^>]*>/.exec(markup)?.[0];
  return tag === undefined ? null : (/data-fraction="([^"]+)"/.exec(tag)?.[1] ?? null);
};

describe("limit values", () => {
  it("keeps two decimals under 1% so a figure and its cap can be compared", () => {
    expect(formatLimitValue({ unit: "ratio-of-equity" }, 0.0023453)).toBe("0.23%");
    expect(formatLimitValue({ unit: "ratio-of-equity" }, 0.0025)).toBe("0.25%");
    expect(formatLimitValue({ unit: "ratio-of-equity" }, 0.097)).toBe("9.7%");
    expect(formatLimitValue({ unit: "ratio-of-equity" }, 1)).toBe("100%");
    expect(formatLimitValue({ unit: "count" }, 4)).toBe("4");
    expect(formatLimitValue({ unit: "count" }, null)).toBe("—");
  });
});

describe("the ring gauge", () => {
  it("states the peak when it differs from usage, and omits it when it does not", () => {
    expect(render(gauge({}), false)).toContain(">peak 9.7%</span>");
    expect(render(gauge({ usage: 0.0023453, peak: 0.0023453 }), false)).not.toMatch(/>peak [^<]*<\/span>/);
  });

  it("fills to the peak only when the account is flat after the close, and still states current usage", () => {
    const flat = gauge({});
    expect(arcOf(render(flat, false))).toBeNull();
    const atRest = render(flat, true);
    expect(arcOf(atRest)).toBe("0.647");
    expect(atRest).toContain(">0.00%</span>");
    const holding = gauge({ usage: 0.05 });
    expect(arcOf(render(holding, true))).toBe(arcOf(render(holding, false)));
  });
});
