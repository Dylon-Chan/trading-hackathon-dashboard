import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const PipelinePanel: PanelComponent<"pipeline"> = ({ span, rows }) => <Card title={FEATURES.pipeline.title} span={span} rows={rows} loading />;
