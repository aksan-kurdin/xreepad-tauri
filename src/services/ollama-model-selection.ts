export async function resolveOllamaModel(
  savedModel: string,
  installedModels: string[],
  chooseModel: (models: string[]) => Promise<string | null>,
  saveModel: (model: string) => Promise<void>,
): Promise<string | null> {
  if (!installedModels.length) {
    throw new Error("Ollama is running but has no installed models.");
  }
  if (savedModel) {
    if (!installedModels.includes(savedModel)) {
      throw new Error(
        `Saved Ollama model "${savedModel}" is not installed. Choose an installed model in Preferences.`,
      );
    }
    return savedModel;
  }
  const selected = await chooseModel(installedModels);
  if (selected === null) return null;
  if (!installedModels.includes(selected)) {
    throw new Error("Choose a model from the installed Ollama models.");
  }
  await saveModel(selected);
  return selected;
}
