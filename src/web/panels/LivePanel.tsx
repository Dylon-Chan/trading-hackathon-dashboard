import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const LivePanel: PanelComponent<"live"> = ({ span, rows }) => <Card title={FEATURES.live.title} span={span} rows={rows} loading />;
