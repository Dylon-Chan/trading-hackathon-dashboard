import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const EquityPanel: PanelComponent<"equity"> = ({ span, rows }) => <Card title={FEATURES.equity.title} span={span} rows={rows} loading />;
