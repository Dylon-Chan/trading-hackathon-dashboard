import { describe, it } from "vitest";

describe("books against the 19 Nov store fixture", () => {
  it.todo("18 Nov's MDLN close was logged by two Watchdog runs and counts once: 3 closed trades, the Reporter says 4");
  it.todo("MDLN risk is 248 × |38.766 − 37.83| = 232.13, not the 250.48 on the ticket, and gross P&L is 62.992");
  it.todo("fees come from the equity curve: 4.011 over 18 Nov's four fills, 2.004 over 17 Nov's two");
  it.todo("both MDLN EXIT lines stay in the decision log, the later one marked duplicateOf");
  it.todo("17 Nov's 400 test-scout lines are in the log and in no trading figure, and the funnel's scouted stage counts watchlist candidates");
});
