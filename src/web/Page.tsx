import { m } from "motion/react";
import type { ReactNode } from "react";
import { useDashboard } from "./data";
import { DURATION, EASE } from "./motion";
import { PAGES, type PageId } from "./pages";
import { loadingCard, renderPlacement } from "./panels";
import { Bento, Card, Presence } from "./ui";

/** The skeleton is a page of its own. When the data arrives it fades out over the real page, which then runs its entrance. */
export function Page(props: { readonly id: PageId }): ReactNode {
  const { data: doc, unreachable } = useDashboard();
  const page = PAGES[props.id];
  return (
    <Presence initial popLayout>
      {doc === null ? (
        <m.div key="loading" exit={{ opacity: 0 }} transition={{ duration: DURATION.fast, ease: EASE.out }}>
          <Bento>{unreachable ? <Card title="Dashboard" span={12} error="memory-store" /> : page.panels.map(loadingCard)}</Bento>
        </m.div>
      ) : (
        <m.div key="ready" exit={{ opacity: 0 }} transition={{ duration: DURATION.fast, ease: EASE.out }}>
          <Bento>{page.panels.map((placement) => renderPlacement(placement, doc, page.size))}</Bento>
        </m.div>
      )}
    </Presence>
  );
}
