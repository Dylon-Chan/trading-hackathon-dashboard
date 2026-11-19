import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const FunnelPanel: PanelComponent<"funnel"> = ({ span, rows }) => <Card title={FEATURES.funnel.title} span={span} rows={rows} loading />;
