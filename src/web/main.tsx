import "./theme";
import "@fontsource-variable/urbanist/wght.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { usePageSwap, watchMotionPreference } from "./motion";
import { Page } from "./Page";
import { pageIdForPath } from "./pages";
import { useRoute } from "./route";
import { Shell } from "./ui";
import { MotionRoot, Stage } from "./ui/Motion";

function App() {
  const { path } = useRoute();
  const target = pageIdForPath(path);
  const { shown, leaving } = usePageSwap(target);
  return (
    <Shell page={target} shown={shown}>
      <Stage leaving={leaving}>
        <Page key={shown} id={shown} />
      </Stage>
    </Shell>
  );
}

watchMotionPreference();

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");

createRoot(root).render(
  <StrictMode>
    <MotionRoot>
      <App />
    </MotionRoot>
  </StrictMode>,
);
