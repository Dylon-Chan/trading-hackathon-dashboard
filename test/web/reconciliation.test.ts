import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReconciliationCard } from "../../src/web/panels/ReconciliationCard";
import { sampleScenario } from "../fixtures/dashboard.sample";

const { dashboard } = sampleScenario("closed");
const trades = dashboard.features.trades;
const metrics = dashboard.features.metrics;
if (trades.state !== "data" || metrics.state !== "data") throw new Error("the closed scenario has no trades or metrics");

const day = trades.view.reconciliation[0];
if (day === undefined) throw new Error("the closed scenario has no reconciled day");

const render = (reporter: typeof metrics.view.reporter): string =>
  renderToStaticMarkup(createElement(ReconciliationCard, { reporter, reconciliation: trades.view.reconciliation, error: null }));

describe("the reconciliation card", () => {
  it("sets the Reporter's figures beside the recomputed ones with the cause", () => {
    const html = render(metrics.view.reporter);
    expect(html).toContain("Reporter vs dashboard");
    expect(html).toContain("Closed trades");
    expect(html).toContain("Duplicate exit");
  });

  it("lists each day's gross P&L, equity change, implied fees and filled orders", () => {
    const html = render(null);
    for (const head of ["Gross P&amp;L", "Equity change", "Implied fees", "Filled orders"]) expect(html).toContain(head);
    expect(html).toContain("$2.00");
    expect(html).toContain("$4.01");
  });

  it("says so when there is no report, or when the report matches", () => {
    expect(render(null)).toContain("No report yet");
    expect(render({ date: day.date, differences: [] })).toContain("No differences");
  });
});
