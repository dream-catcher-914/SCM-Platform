import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { App } from "./App";

describe("App", () => {
  it("shows the API as reachable when /healthz responds", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ status: "ok", environment: "test" }),
    );

    render(<App />);

    expect(await screen.findByText("API: reachable (test)")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/healthz", expect.anything());
  });

  it("shows the API as unreachable when /healthz fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));

    render(<App />);

    expect(await screen.findByText("API: unreachable (HTTP 503)")).toBeInTheDocument();
  });
});
