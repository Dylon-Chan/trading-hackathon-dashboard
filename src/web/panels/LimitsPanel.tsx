import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const LimitsPanel: PanelComponent<"limits"> = ({ span, rows }) => <Card title={FEATURES.limits.title} span={span} rows={rows} loading />;
