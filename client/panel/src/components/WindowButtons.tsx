import { useEffect, useState } from "react";
import { Minimize2, Expand, X, Minimize } from "lucide-react";

type WindowAction = "minimize" | "maximize" | "close";

function sendWindowAction(action: WindowAction) {
  (window as Window & { chrome?: { webview?: { postMessage: (message: unknown) => void } } })
    .chrome?.webview?.postMessage({ type: "window-action", action });
}

export function WindowButtons() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const webview = (window as Window & {
      chrome?: { webview?: { addEventListener: (type: string, listener: (event: MessageEvent) => void) => void; removeEventListener: (type: string, listener: (event: MessageEvent) => void) => void } };
    }).chrome?.webview;
    if (!webview) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === "window-state") {
        setMaximized(Boolean(event.data.maximized));
      }
    };

    webview.addEventListener("message", handleMessage);
    return () => webview.removeEventListener("message", handleMessage);
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        title="Minimize"
        aria-label="Minimize window"
        onClick={() => sendWindowAction("minimize")}
        className="!size-9 !min-h-0 !justify-center !rounded-full !p-0 secondary"
      >
        <Minimize2 size={18} strokeWidth={2.25} />
      </button>
      <button
        type="button"
        title={maximized ? "Restore" : "Maximize"}
        aria-label={maximized ? "Restore window" : "Maximize window"}
        onClick={() => sendWindowAction("maximize")}
        className="!size-9 !min-h-0 !justify-center !rounded-full !p-0 secondary"
      >
        {maximized ? <Minimize size={17} strokeWidth={2.25} /> : <Expand size={18} strokeWidth={2.25} />}
      </button>
      <button
        type="button"
        title="Close"
        aria-label="Close window"
        onClick={() => sendWindowAction("close")}
        className="!size-9 !min-h-0 !justify-center !rounded-full !p-0 secondary hover:bg-rose-500"
      >
        <X size={18} strokeWidth={2.25} />
      </button>
    </div>
  );
}