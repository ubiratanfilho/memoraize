// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./data";

const update = vi.fn();

beforeEach(() => {
  vi.stubEnv("VERCEL_DEPLOYMENT_ID", "dpl_open");
  window.addEventListener("memoraize:update", update);
});

afterEach(() => {
  window.removeEventListener("memoraize:update", update);
  update.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("an open tab notices a new deployment without losing a successful request", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { review_id: 1 },
        { headers: { "X-Memoraize-Deployment": "dpl_new" } },
      ),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(api("/review/rate", "POST")).resolves.toEqual({ review_id: 1 });
  expect(update).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
});

test("unknown errors from a different build explain how to recover without resubmitting", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { detail: "unknown_to_this_build" },
        { status: 403, headers: { "X-Memoraize-Deployment": "dpl_new" } },
      ),
    );
  vi.stubGlobal("fetch", fetch);
  await expect(
    api("/sources/1/generate?method=ai", "POST"),
  ).rejects.toMatchObject({ code: "update_available" });
  expect(update).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
});

test("a known error keeps its specific recovery instructions after a release", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { detail: "generation_confirmation" },
          { status: 403, headers: { "X-Memoraize-Deployment": "dpl_new" } },
        ),
      ),
  );
  await expect(api("/sources/1/generate", "POST")).rejects.toThrow(
    "confirm AI generation",
  );
});

test("matching deployments and local servers need no update", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({}, { headers: { "X-Memoraize-Deployment": "dpl_open" } }),
    )
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      Response.json({}, { headers: { "X-Memoraize-Deployment": "dpl_new" } }),
    );
  vi.stubGlobal("fetch", fetch);
  await api("/home");
  await api("/home");
  vi.stubEnv("VERCEL_DEPLOYMENT_ID", "");
  await api("/home");
  expect(update).not.toHaveBeenCalled();
});
