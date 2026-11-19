import type { ReactNode } from "react";
import { useDashboard } from "./data";
import { PAGES, type PageId } from "./pages";
import { loadingCard, renderPanel } from "./panels";
import { Bento, Card, Shell } from "./ui";

/** Every page is this component. Adding a page is one entry in `PAGES`. */
export function Page(props: { readonly id: PageId }): ReactNode {
  const { data: doc, unreachable } = useDashboard();
  const page = PAGES[props.id];
  if (doc === null) {
    return (
      <Shell page={props.id}>
        <Bento>{unreachable ? <Card title="Dashboard" span={12} error="memory-store" /> : page.panels.map(loadingCard)}</Bento>
      </Shell>
    );
  }
  return (
    <Shell page={props.id}>
      <Bento>{page.panels.map((placement) => renderPanel(placement, doc, page.size))}</Bento>
    </Shell>
  );
}
