import type { RepoTarget } from "../types/domain.js";

export type CliArgs = {
  getArgumentValue: (...names: string[]) => string | undefined;
  hasFlag: (name: string) => boolean;
};

export function createCliArgs(argv = process.argv): CliArgs {
  return {
    getArgumentValue(...names: string[]) {
      for (const name of names) {
        const prefixedName = `--${name}=`;
        const inlineArgument = argv.find((argument) => argument.startsWith(prefixedName));

        if (inlineArgument) {
          return inlineArgument.slice(prefixedName.length);
        }

        const flag = `--${name}`;
        const index = argv.indexOf(flag);

        if (index !== -1) {
          return argv[index + 1];
        }
      }

      return undefined;
    },
    hasFlag(name: string) {
      return argv.includes(`--${name}`);
    },
  };
}

export function parsePositiveInteger(raw: string, label: string) {
  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${raw}`);
  }

  return parsed;
}

export function parseOptionalPositiveInteger(raw: string | undefined, label: string) {
  if (raw === undefined) {
    return undefined;
  }

  return parsePositiveInteger(raw, label);
}

export function parseRepoTarget(getArgumentValue: CliArgs["getArgumentValue"]): RepoTarget {
  return {
    owner: getArgumentValue("owner") ?? process.env.TARGET_OWNER ?? "fastapi",
    repo: getArgumentValue("repo") ?? process.env.TARGET_REPO ?? "fastapi",
  };
}
