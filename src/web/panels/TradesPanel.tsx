import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const TradesPanel: PanelComponent<"trades"> = ({ span, rows }) => <Card title={FEATURES.trades.title} span={span} rows={rows} loading />;
