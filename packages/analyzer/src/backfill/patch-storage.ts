export type PatchStorageMode = "full" | "truncated" | "none";

export type PatchStorageOptions = {
  mode: PatchStorageMode;
  maxLength: number;
};

export const defaultPatchStorageMode: PatchStorageMode = "truncated";
export const defaultPatchStorageMaxLength = 12000;

export function applyPatchStoragePolicy(patch: string | null | undefined, options: PatchStorageOptions) {
  if (!patch || options.mode === "none") {
    return undefined;
  }

  if (options.mode === "full") {
    return patch;
  }

  if (patch.length <= options.maxLength) {
    return patch;
  }

  const omittedCharacters = patch.length - options.maxLength;

  return `${patch.slice(0, options.maxLength)}\n\n[patch truncated; omitted ${omittedCharacters} characters]`;
}

export function describePatchStorage(options: PatchStorageOptions) {
  if (options.mode === "full") {
    return "full patch storage";
  }

  if (options.mode === "none") {
    return "no patch storage";
  }

  return `truncated patch storage (max ${options.maxLength} characters per file patch)`;
}
