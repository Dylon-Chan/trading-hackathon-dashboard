import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const MetricsPanel: PanelComponent<"metrics"> = ({ span, rows }) => <Card title={FEATURES.metrics.title} span={span} rows={rows} loading />;
