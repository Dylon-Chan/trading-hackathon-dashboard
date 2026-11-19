import type { ReactNode } from "react";
import { useDashboard } from "./data";
import { PAGES, renderPanel, type PageId } from "./panels";
import { Bento, Shell } from "./ui";

/** Every page is this component. Adding a page is one entry in `PAGES`. */
export function Page(props: { readonly id: PageId }): ReactNode {
  const { data: doc } = useDashboard();
  if (doc === null) return <Shell>{null}</Shell>;
  const page = PAGES[props.id];
  return (
    <Shell>
      <Bento>{page.panels.map((feature) => renderPanel(feature, doc, page.size))}</Bento>
    </Shell>
  );
}
