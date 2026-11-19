import { describe, expect, it } from "vitest";
import {
  exchangeClockOf,
  instantAtExchangeClock,
  instantFromEpochMicros,
  instantFromEpochMillis,
  instantFromIso,
  parseExchangeClock,
  parseSessionDate,
  sessionDateOf,
  sessionInFocus,
  type Instant,
  type SessionDate,
  type TradingCalendar,
} from "../../src/contract/time";

const calendar: TradingCalendar = {
  timezone: "America/New_York",
  sessions: ["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-23", "2026-11-27"] as SessionDate[],
  halfDays: ["2026-11-27"] as SessionDate[],
};

function iso(text: string): Instant {
  const at = instantFromIso(text);
  if (at === null) throw new Error(`bad fixture: ${text}`);
  return at;
}

function date(text: string): SessionDate {
  const parsed = parseSessionDate(text);
  if (parsed === null) throw new Error(`bad fixture: ${text}`);
  return parsed;
}

function clock(text: string) {
  const parsed = parseExchangeClock(text);
  if (parsed === null) throw new Error(`bad fixture: ${text}`);
  return parsed;
}

describe("instantFromIso", () => {
  it("reads a journal timestamp with an offset", () => {
    expect(instantFromIso("2026-11-18T11:15:03-05:00")).toBe(Date.UTC(2026, 10, 18, 16, 15, 3));
  });

  it("reads Z and truncates nanoseconds to milliseconds", () => {
    expect(instantFromIso("2026-11-18T20:55:00.666735417Z")).toBe(Date.UTC(2026, 10, 18, 20, 55, 0, 666));
    expect(instantFromIso("2026-11-18T20:55:00Z")).toBe(Date.UTC(2026, 10, 18, 20, 55, 0));
  });

  it("accepts an offset without a colon and a time without seconds", () => {
    expect(instantFromIso("2026-11-18T11:15+0530")).toBe(Date.UTC(2026, 10, 18, 5, 45));
  });

  it.each([
    "",
    "2026-11-18",
    "2026-11-18T11:15:03",
    "2026-11-18 11:15:03Z",
    "2026-13-01T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2026-11-18T24:00:00Z",
    "2026-11-18T11:60:00Z",
    "2026-11-18T11:15:03+25:00",
    "yesterday",
  ])("rejects %j", (text) => {
    expect(instantFromIso(text)).toBeNull();
  });
});

describe("instantFromEpochMicros", () => {
  it("reads Moomoo create_time", () => {
    expect(instantFromEpochMicros("1795035086000000")).toBe(1795035086000);
    expect(instantFromEpochMicros("1795035086123999")).toBe(1795035086123);
  });

  it.each(["", "abc", "-5", "1.5", "99999999999999999999"])("rejects %j", (text) => {
    expect(instantFromEpochMicros(text)).toBeNull();
  });
});

describe("instantFromEpochMillis", () => {
  it("accepts finite numbers and rejects the rest", () => {
    expect(instantFromEpochMillis(1795035086000.9)).toBe(1795035086000);
    expect(instantFromEpochMillis(Number.NaN)).toBeNull();
    expect(instantFromEpochMillis(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("exchange date and clock", () => {
  it("maps an instant to the exchange day, not the UTC day", () => {
    const lateEvening = iso("2026-11-19T01:30:00Z");
    expect(sessionDateOf(lateEvening, calendar)).toBe("2026-11-18");
    expect(exchangeClockOf(lateEvening, calendar)).toBe("20:30");
  });

  it("formats midnight as 00:00, not 24:00", () => {
    expect(exchangeClockOf(iso("2026-11-18T05:00:00Z"), calendar)).toBe("00:00");
  });

  it("follows daylight saving", () => {
    expect(exchangeClockOf(iso("2026-07-15T13:30:00Z"), calendar)).toBe("09:30");
    expect(exchangeClockOf(iso("2026-11-02T14:30:00Z"), calendar)).toBe("09:30");
  });
});

describe("instantAtExchangeClock", () => {
  it("converts a Memory Store folder stamp in winter time", () => {
    expect(instantAtExchangeClock(date("2026-11-18"), clock("15:50"), calendar)).toBe(Date.UTC(2026, 10, 18, 20, 50));
  });

  it("converts in summer time and around both changeovers", () => {
    expect(instantAtExchangeClock(date("2026-07-15"), clock("09:30"), calendar)).toBe(Date.UTC(2026, 6, 15, 13, 30));
    expect(instantAtExchangeClock(date("2026-11-02"), clock("09:30"), calendar)).toBe(Date.UTC(2026, 10, 2, 14, 30));
    expect(instantAtExchangeClock(date("2026-03-09"), clock("09:30"), calendar)).toBe(Date.UTC(2026, 2, 9, 13, 30));
  });

  it("round-trips through sessionDateOf and exchangeClockOf", () => {
    for (const [d, c] of [
      ["2026-11-17", "09:45"],
      ["2026-11-27", "12:50"],
      ["2026-07-01", "00:00"],
      ["2026-12-31", "23:59"],
    ] as const) {
      const at = instantAtExchangeClock(date(d), clock(c), calendar);
      expect(sessionDateOf(at, calendar)).toBe(d);
      expect(exchangeClockOf(at, calendar)).toBe(c);
    }
  });
});

describe("parseSessionDate and parseExchangeClock", () => {
  it("accepts real dates and clocks", () => {
    expect(parseSessionDate("2026-11-18")).toBe("2026-11-18");
    expect(parseExchangeClock("15:50")).toBe("15:50");
  });

  it.each(["2026-02-30", "2026-13-01", "2026-1-1", "20261118", "2026-11-18T00:00"])("rejects date %j", (text) => {
    expect(parseSessionDate(text)).toBeNull();
  });

  it.each(["24:00", "12:60", "9:30", "1550"])("rejects clock %j", (text) => {
    expect(parseExchangeClock(text)).toBeNull();
  });
});

describe("sessionInFocus", () => {
  it("is the exchange date when that is a session", () => {
    expect(sessionInFocus(iso("2026-11-19T15:00:00Z"), calendar)).toBe("2026-11-19");
  });

  it("uses the exchange date, so 22:00 ET on a session is still that session", () => {
    expect(sessionInFocus(iso("2026-11-19T03:00:00Z"), calendar)).toBe("2026-11-18");
  });

  it("is the latest earlier session on a weekend and on a holiday", () => {
    expect(sessionInFocus(iso("2026-11-21T15:00:00Z"), calendar)).toBe("2026-11-20");
    expect(sessionInFocus(iso("2026-11-26T15:00:00Z"), calendar)).toBe("2026-11-23");
  });

  it("is null before the first session", () => {
    expect(sessionInFocus(iso("2026-11-16T15:00:00Z"), calendar)).toBeNull();
  });
});
