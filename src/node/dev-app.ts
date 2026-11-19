import { createApp } from "./app";
import { engineOptionsFromEnv, openEngine } from "./engine";

const engine = await openEngine(engineOptionsFromEnv(process.env));
void engine.run(new AbortController().signal);

export default createApp(engine);
