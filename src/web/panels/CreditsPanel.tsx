import { FEATURES } from "../../contract/dashboard";
import type { PanelComponent } from "../panels";
import { Card } from "../ui";

export const CreditsPanel: PanelComponent<"credits"> = ({ span, rows }) => <Card title={FEATURES.credits.title} span={span} rows={rows} loading />;
