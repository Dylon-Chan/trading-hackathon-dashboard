import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const LegsPanel: PanelComponent<"legs"> = ({ span, rows }) => <Card title={FEATURES.legs.title} span={span} rows={rows} loading />;
