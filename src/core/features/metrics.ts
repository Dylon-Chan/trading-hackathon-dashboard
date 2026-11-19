import type { MetricsView, ReporterCrossCheck, SharpeEstimate, TradeStats } from "../../contract/dashboard";
import { sessionDateOf, type SessionDate } from "../../contract/time";
import type { Trade } from "../../contract/vocabulary";
import type { Books } from "../books";
import type { ReporterReport } from "../store";
import { maxDrawdown, mean, sampleStdev, sum } from "./math";

const TRADING_DAYS_PER_YEAR = 252;

type ClosedTrade = Trade & { readonly netPnlUsd: number; readonly grossPnlUsd: number; readonly feesUsd: number };

function closedTrades(trades: readonly Trade[]): ClosedTrade[] {
  return trades.filter((trade): trade is ClosedTrade => trade.netPnlUsd !== null && trade.grossPnlUsd !== null && trade.feesUsd !== null);
}

function statsOf(trades: readonly ClosedTrade[], pnl: (trade: ClosedTrade) => number = (trade) => trade.netPnlUsd): TradeStats {
  const values = trades.map(pnl);
  const wins = values.filter((value) => value > 0);
  const losses = values.filter((value) => value <= 0);
  const lossTotal = Math.abs(sum(losses));
  return {
    closed: trades.length,
    hitRate: trades.length === 0 ? null : wins.length / trades.length,
    averageWinUsd: mean(wins),
    averageLossUsd: mean(losses),
    expectancyUsd: mean(values),
    expectancyR: mean(trades.flatMap((trade) => (trade.r === null ? [] : [trade.r]))),
    profitFactor: lossTotal === 0 ? null : sum(wins) / lossTotal,
    netPnlUsd: sum(trades.map((trade) => trade.netPnlUsd)),
    feesUsd: sum(trades.map((trade) => trade.feesUsd)),
  };
}

function sharpeOf(returns: readonly number[]): SharpeEstimate {
  const n = returns.length;
  const average = mean(returns);
  const deviation = sampleStdev(returns);
  if (average === null || deviation === null || deviation === 0) return { annualised: null, n, standardError: null };
  const daily = average / deviation;
  return {
    annualised: daily * Math.sqrt(TRADING_DAYS_PER_YEAR),
    n,
    standardError: Math.sqrt((1 + daily ** 2 / 2) / n) * Math.sqrt(TRADING_DAYS_PER_YEAR),
  };
}

interface Returns {
  readonly dates: readonly SessionDate[];
  readonly values: readonly number[];
}

function returnsOf(closes: readonly { readonly date: SessionDate; readonly equity: number }[], startEquity: number): Returns {
  return {
    dates: closes.map((close) => close.date),
    values: closes.map((close, index) => close.equity / (index === 0 ? startEquity : (closes[index - 1]?.equity ?? startEquity)) - 1),
  };
}

const MONEY_TOLERANCE = 0.005;
const RATIO_TOLERANCE = 1e-6;

/**
 * The Reporter's latest `reports/<date>.json` against this page's figures over the same sessions.
 * A closed-trade surplus equal to the number of repeated EXIT lines is the duplicate exit. Money
 * figures that match once fees are added back are the gross-versus-net difference.
 */
function crossCheck(books: Books, report: ReporterReport): ReporterCrossCheck {
  const calendar = books.config.calendar;
  const asOf = report.date;
  const closes = books.state.closes.filter((close) => close.date <= asOf);
  const closed = closedTrades(books.trades).filter((trade) => trade.exit !== null && sessionDateOf(trade.exit.at, calendar) <= asOf);
  const net = statsOf(closed);
  const gross = statsOf(closed, (trade) => trade.grossPnlUsd);
  const repeatedExits = books.journal.entries.filter(
    ({ decision }) => decision.action === "EXIT" && decision.duplicateOf !== null && decision.provenance === "trading" && decision.date <= asOf,
  ).length;
  const duplicateExit = repeatedExits > 0 && report.closedTrades - net.closed === repeatedExits;
  const returns = returnsOf(closes, books.config.startEquity);

  const differences: ReporterCrossCheck["differences"][number][] = [];
  const compare = (
    figure: ReporterCrossCheck["differences"][number]["figure"],
    reporter: number | null,
    dashboard: number | null,
    tolerance: number,
    grossFigure: number | null = null,
  ): void => {
    if (reporter === dashboard || (reporter !== null && dashboard !== null && Math.abs(reporter - dashboard) <= tolerance)) return;
    const matchesGross = reporter !== null && grossFigure !== null && Math.abs(reporter - grossFigure) <= tolerance;
    const isTradeFigure = figure === "closed-trades" || figure === "hit-rate" || figure === "expectancy" || figure === "profit-factor";
    const cause = isTradeFigure && duplicateExit ? "duplicate-exit" : matchesGross ? "gross-vs-net" : "unexplained";
    differences.push({ figure, reporter, dashboard, cause });
  };
  compare("closed-trades", report.closedTrades, net.closed, 0);
  compare("hit-rate", report.hitRate, net.hitRate, RATIO_TOLERANCE, gross.hitRate);
  compare("expectancy", report.expectancyUsd, net.expectancyUsd, MONEY_TOLERANCE, gross.expectancyUsd);
  compare("profit-factor", report.profitFactor, net.profitFactor, RATIO_TOLERANCE, gross.profitFactor);
  compare("cumulative-return", report.cumulativeReturn, (closes.at(-1)?.equity ?? books.config.startEquity) / books.config.startEquity - 1, RATIO_TOLERANCE);
  compare("max-drawdown", report.maxDrawdown, maxDrawdown([books.config.startEquity, ...closes.map((close) => close.equity)]), RATIO_TOLERANCE);
  compare("sharpe", report.sharpeAnnualised, sharpeOf(returns.values).annualised, RATIO_TOLERANCE);
  return { date: report.date, differences };
}

/**
 * Feature 6.
 *   returns r_i = close_i / close_(i−1) − 1 with close_0 = startEquity; n = returns.length
 *   S_d = mean(r) / sampleStdev(r); null when n < 2 or stdev = 0
 *   sharpe.annualised    = S_d × √252
 *   sharpe.standardError = √((1 + S_d² / 2) / n) × √252
 *   maxDrawdown.closes over closes; .intraday over every observation
 *   trade stats over closed trades on netPnlUsd; a win is netPnlUsd > 0
 */
export function deriveMetrics(books: Books): MetricsView {
  const { config, state } = books;
  const startEquity = config.startEquity;
  const closes = state.closes;
  const returns = returnsOf(closes, startEquity);
  let worstDay: MetricsView["worstDay"] = null;
  returns.values.forEach((dayReturn, index) => {
    const date = returns.dates[index];
    if (date !== undefined && (worstDay === null || dayReturn < worstDay.dayReturn)) worstDay = { date, dayReturn };
  });
  const closed = closedTrades(books.trades);
  const latest = books.account.at(-1);
  const reports = [...state.reports.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const report = reports.at(-1);
  return {
    sessions: closes.length,
    cumulativeReturn: (closes.at(-1)?.equity ?? startEquity) / startEquity - 1,
    latestEquity: latest === undefined ? null : { equity: latest.equity, asOf: latest.asOf },
    maxDrawdown: {
      closes: maxDrawdown([startEquity, ...closes.map((close) => close.equity)]),
      intraday: maxDrawdown([startEquity, ...books.account.map((observation) => observation.equity)]),
    },
    worstDay,
    trades: statsOf(closed),
    sharpe: sharpeOf(returns.values),
    byLeg: config.legs.map((leg) => ({ leg, ...statsOf(closed.filter((trade) => trade.leg === leg)) })),
    reporter: report === undefined ? null : crossCheck(books, report),
  };
}
