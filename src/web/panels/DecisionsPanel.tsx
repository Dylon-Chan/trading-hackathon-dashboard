import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const DecisionsPanel: PanelComponent<"decisions"> = ({ span, rows }) => <Card title={FEATURES.decisions.title} span={span} rows={rows} loading />;
