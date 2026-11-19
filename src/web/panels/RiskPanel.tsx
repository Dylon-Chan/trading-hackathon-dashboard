import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const RiskPanel: PanelComponent<"risk"> = ({ span, rows }) => <Card title={FEATURES.risk.title} span={span} rows={rows} loading />;
