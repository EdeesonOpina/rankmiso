import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const harness = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("wxt/browser", () => ({ browser: { permissions: { request: harness.request } } }));
import BingWebmasterPanel from "../src/components/workbench/BingWebmasterPanel.vue";
beforeEach(() => {
  harness.request.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());
describe("Bing Webmaster panel", () => {
  it("requests access only after connect, renders real fixture rows, and removes credentials on disconnect", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ d: [{ Url: "https://example.com/", IsVerified: true }] })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ d: [{ Date: "/Date(0)/", Clicks: 7, Impressions: 30 }] })),
      );
    vi.stubGlobal("fetch", fetcher);
    const wrapper = mount(BingWebmasterPanel);
    expect(harness.request).not.toHaveBeenCalled();
    await wrapper.find('input[type="password"]').setValue("private-key");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Connect Bing")!
      .trigger("click");
    await flushPromises();
    expect(harness.request).toHaveBeenCalledWith({ origins: ["https://ssl.bing.com/*"] });
    expect(wrapper.text()).toContain("https://example.com/");
    expect(wrapper.text()).not.toContain("private-key");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Load Bing report")!
      .trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("1970-01-01T00:00:00.000Z");
    expect(wrapper.text()).toContain("30");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Disconnect Bing")!
      .trigger("click");
    expect(wrapper.text()).toContain("credentials removed");
    expect((wrapper.find('input[type="password"]').element as HTMLInputElement).value).toBe("");
  });
  it("does not contact Bing if permission is denied", async () => {
    harness.request.mockResolvedValue(false);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const wrapper = mount(BingWebmasterPanel);
    await wrapper.find('input[type="password"]').setValue("private-key");
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(fetcher).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("not granted");
  });
  it("does not display raw permission errors or start requests after unmount", async () => {
    let resolvePermission!: (allowed: boolean) => void;
    harness.request.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolvePermission = resolve;
      }),
    );
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const wrapper = mount(BingWebmasterPanel);
    await wrapper.find('input[type="password"]').setValue("private-key");
    await wrapper.find("button").trigger("click");
    wrapper.unmount();
    resolvePermission(true);
    await flushPromises();
    expect(fetcher).not.toHaveBeenCalled();
    harness.request.mockRejectedValueOnce(new Error("private-key"));
    const retry = mount(BingWebmasterPanel);
    await retry.find('input[type="password"]').setValue("private-key");
    await retry.find("button").trigger("click");
    await flushPromises();
    expect(retry.text()).not.toContain("private-key");
    expect(retry.text()).toContain("Bing request failed");
  });
});
