import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ appInfo: vi.fn(), getSetting: vi.fn(), setSetting: vi.fn(), updateCheck: vi.fn(), updateDownload: vi.fn(), updateInstall: vi.fn(), confirm: vi.fn(), leave: vi.fn(), toast: vi.fn() }));
vi.mock("../lib/tauri/commands", () => calls);
vi.mock("../lib/tauri/events", () => ({ onUpdateProgress: () => Promise.resolve(() => {}) }));
vi.mock("../lib/leaving", () => ({ leaveApp: calls.leave }));
vi.mock("./confirmStore", () => ({ confirmAction: calls.confirm }));
vi.mock("./toastStore", () => ({ pushErrorToast: calls.toast }));
import { startUpdates, useUpdateStore } from "./updateStore";

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  useUpdateStore.setState({ enabled: false, auto: false, version: null, checking: false, done: null });
});
afterEach(() => void vi.useRealTimers());

describe("startUpdates", () => {
  it("looks once the settings are known, however long they take", async () => {
    calls.appInfo.mockReturnValue(new Promise((resolve) => setTimeout(() => resolve({ updates: true }), 20_000)));
    calls.getSetting.mockResolvedValue(null);
    calls.updateCheck.mockResolvedValue("0.2.0");
    const stop = startUpdates();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.updateCheck).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(useUpdateStore.getState().version).toBe("0.2.0");
    stop();
  });

  it("does not look when it was turned off", async () => {
    calls.appInfo.mockResolvedValue({ updates: true });
    calls.getSetting.mockResolvedValue("off");
    const stop = startUpdates();
    await vi.advanceTimersByTimeAsync(7 * 3_600_000);
    expect(calls.updateCheck).not.toHaveBeenCalled();
    stop();
  });
});

describe("install", () => {
  beforeEach(() => useUpdateStore.setState({ enabled: true, version: "0.2.0" }));

  it("keeps this version when there is work that is not let go", async () => {
    calls.confirm.mockResolvedValue(true);
    calls.leave.mockResolvedValue(false);
    await useUpdateStore.getState().install();
    expect(calls.updateDownload).toHaveBeenCalled();
    expect(calls.updateInstall).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().done).toBeNull();
  });

  it("says that a download was not signed and offers it again", async () => {
    calls.confirm.mockResolvedValue(true);
    calls.updateDownload.mockRejectedValue("The download is not signed by DBFlow, so it was not installed");
    await useUpdateStore.getState().install();
    expect(calls.toast).toHaveBeenCalledTimes(1);
    expect(calls.updateInstall).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().version).toBe("0.2.0");
  });
});
