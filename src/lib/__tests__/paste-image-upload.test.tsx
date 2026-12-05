/**
 * 「粘贴上传图片」回归测试（2026-12-05）
 *
 * 锁住：
 *   1. 从剪贴板事件里只挑图片（text/plain 等忽略），items 与 files 重复时不重复上传；
 *   2. paste 时带 SKU 上传到 /api/admin/upload，成功后回调 URL；
 *   3. 401 时给出「重新登录」提示；
 *   4. 剪贴板里没有图片时不拦截默认粘贴行为（textarea 粘贴文本照常）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  extractClipboardImages,
  usePasteImageUpload,
} from "@/lib/use-paste-image-upload";

function makeFile(name = "screenshot.png", type = "image/png", size = 3) {
  return new File([new Uint8Array(size)], name, { type });
}

function dispatchPaste(clipboardData: any) {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as any;
  event.clipboardData = clipboardData;
  act(() => {
    document.dispatchEvent(event);
  });
  return event;
}

describe("extractClipboardImages", () => {
  it("只挑 image/*，忽略 text/plain", () => {
    const img = makeFile();
    const files = extractClipboardImages({
      items: [
        { kind: "string", type: "text/plain" },
        { kind: "file", type: "image/png", getAsFile: () => img },
      ],
      files: [],
    });
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("screenshot.png");
  });

  it("items 与 files 指向同一文件时去重", () => {
    const img = makeFile();
    const files = extractClipboardImages({
      items: [{ kind: "file", type: "image/png", getAsFile: () => img }],
      files: [img],
    });
    expect(files).toHaveLength(1);
  });

  it("没有 clipboardData / 没有图片时返回空数组", () => {
    expect(extractClipboardImages(null)).toEqual([]);
    expect(extractClipboardImages({ items: [], files: [] })).toEqual([]);
    expect(
      extractClipboardImages({
        items: [{ kind: "file", type: "application/pdf", getAsFile: () => makeFile("a.pdf", "application/pdf") }],
      })
    ).toEqual([]);
  });
});

describe("usePasteImageUpload", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: "/uploads/TEST/1.jpg" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("粘贴图片 → 带上 SKU 上传并回调 URL", async () => {
    const uploaded = vi.fn();
    const busy = vi.fn();
    const onError = vi.fn();
    renderHook(() =>
      usePasteImageUpload({
        sku: () => "TEST",
        onUploaded: uploaded,
        onBusyChange: busy,
        onError,
      })
    );

    dispatchPaste({
      items: [{ kind: "file", type: "image/png", getAsFile: () => makeFile() }],
      files: [],
    });

    await waitFor(() => expect(uploaded).toHaveBeenCalledWith("/uploads/TEST/1.jpg"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as any[];
    expect(url).toBe("/api/admin/upload");
    const body = init.body as FormData;
    expect(body.get("sku")).toBe("TEST");
    expect(body.get("file")).toBeInstanceOf(File);
    expect(busy).toHaveBeenCalledWith(true);
    expect(busy).toHaveBeenCalledWith(false);
    expect(onError).not.toHaveBeenCalled();
  });

  it("401 时提示重新登录，不回调 URL", async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    const uploaded = vi.fn();
    const onError = vi.fn();
    renderHook(() => usePasteImageUpload({ onUploaded: uploaded, onError }));

    dispatchPaste({
      items: [{ kind: "file", type: "image/png", getAsFile: () => makeFile() }],
    });

    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError.mock.calls[0][0]).toContain("重新登录");
    expect(uploaded).not.toHaveBeenCalled();
  });

  it("没有 SKU 时不带 sku 字段", async () => {
    const uploaded = vi.fn();
    renderHook(() => usePasteImageUpload({ onUploaded: uploaded }));
    dispatchPaste({
      items: [{ kind: "file", type: "image/png", getAsFile: () => makeFile() }],
    });
    await waitFor(() => expect(uploaded).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as any[];
    expect((init.body as FormData).get("sku")).toBeNull();
  });

  it("剪贴板只有文本时不拦截、不上传", async () => {
    const uploaded = vi.fn();
    renderHook(() => usePasteImageUpload({ onUploaded: uploaded }));
    const event = dispatchPaste({
      items: [{ kind: "string", type: "text/plain", getAsFile: () => null }],
      files: [],
    });
    expect(event.defaultPrevented).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(uploaded).not.toHaveBeenCalled();
  });
});
