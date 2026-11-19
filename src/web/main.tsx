import "./theme";
import "@fontsource-variable/urbanist/wght.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchMotionPreference } from "./motion";
import { Page } from "./Page";
import { pageIdForPath } from "./pages";
import { useRoute } from "./route";
import { MotionRoot } from "./ui/Motion";

function App() {
  const { path } = useRoute();
  return <Page id={pageIdForPath(path)} />;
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
