import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const LatencyPanel: PanelComponent<"latency"> = ({ span, rows }) => <Card title={FEATURES.latency.title} span={span} rows={rows} loading />;
