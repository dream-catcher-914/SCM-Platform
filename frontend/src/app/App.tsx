import { useEffect, useState } from "react";

type ApiStatus =
  | { state: "loading" }
  | { state: "ok"; environment: string }
  | { state: "error"; message: string };

/** Placeholder shell. Shows whether the web app can reach the API through the dev proxy. */
export function App() {
  const [status, setStatus] = useState<ApiStatus>({ state: "loading" });

  useEffect(() => {
    const controller = new AbortController();

    fetch("/healthz", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.json()) as { status: string; environment: string };
      })
      .then((body) => setStatus({ state: "ok", environment: body.environment }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStatus({ state: "error", message: error instanceof Error ? error.message : String(error) });
      });

    return () => controller.abort();
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>SCM Platform</h1>
      <p>
        API:{" "}
        {status.state === "loading" && "checking…"}
        {status.state === "ok" && `reachable (${status.environment})`}
        {status.state === "error" && `unreachable (${status.message})`}
      </p>
    </main>
  );
}
