import pin from "../../trading-config.pin.json" with { type: "json" };

/** `trading-config.pin.json`, bundled at build time. Validate it with `readTradingConfig`. */
export const pinnedConfigFile: unknown = pin;
