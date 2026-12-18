import { describe, expect, it, vi } from "vitest";
import { resolveOllamaModel } from "./ollama-model-selection";

describe("Ollama model selection", () => {
  it("uses a saved installed model without prompting", async () => {
    const choose = vi.fn();
    const save = vi.fn();

    await expect(
      resolveOllamaModel("qwen3:4b", ["qwen3:4b"], choose, save),
    ).resolves.toBe("qwen3:4b");
    expect(choose).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("prompts and persists the selected installed model", async () => {
    const choose = vi.fn().mockResolvedValue("llama3.2:3b");
    const save = vi.fn().mockResolvedValue(undefined);

    await expect(
      resolveOllamaModel("", ["llama3.2:3b"], choose, save),
    ).resolves.toBe("llama3.2:3b");
    expect(choose).toHaveBeenCalledWith(["llama3.2:3b"]);
    expect(save).toHaveBeenCalledWith("llama3.2:3b");
  });

  it("does not save or run with a cancelled choice", async () => {
    const save = vi.fn();

    await expect(
      resolveOllamaModel("", ["llama3.2:3b"], async () => null, save),
    ).resolves.toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("reports unavailable Ollama models clearly", async () => {
    await expect(
      resolveOllamaModel("qwen3:4b", ["llama3.2:3b"], async () => null, async () => {}),
    ).rejects.toThrow("Saved Ollama model \"qwen3:4b\" is not installed.");
    await expect(
      resolveOllamaModel("", [], async () => null, async () => {}),
    ).rejects.toThrow("Ollama is running but has no installed models.");
  });
});
