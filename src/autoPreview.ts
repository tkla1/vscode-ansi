import { TextDocument, Uri, workspace } from "vscode";

export const DEFAULT_MAX_AUTO_PREVIEW_SIZE_MB = 5;
export const MAX_INSPECT_LINES = 50;

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_REGEX = /\x1b\[/;

export function hasAnsiEscapesInLines(lines: readonly string[], maxLines = MAX_INSPECT_LINES): boolean {
  const limit = Math.min(lines.length, maxLines);
  for (let i = 0; i < limit; i += 1) {
    if (ANSI_ESCAPE_REGEX.test(lines[i])) {
      return true;
    }
  }
  return false;
}

export function documentHasAnsiEscapes(document: TextDocument, maxLines = MAX_INSPECT_LINES): boolean {
  const limit = Math.min(document.lineCount, maxLines);
  for (let i = 0; i < limit; i += 1) {
    if (ANSI_ESCAPE_REGEX.test(document.lineAt(i).text)) {
      return true;
    }
  }
  return false;
}

export function getMaxAutoPreviewSizeBytes(): number {
  const config = workspace.getConfiguration("iliazeus.vscode-ansi");
  const maxSizeMb = config.get<number>("maxAutoPreviewSizeMB", DEFAULT_MAX_AUTO_PREVIEW_SIZE_MB);
  if (typeof maxSizeMb !== "number" || !Number.isFinite(maxSizeMb) || maxSizeMb <= 0) {
    return DEFAULT_MAX_AUTO_PREVIEW_SIZE_MB * 1024 * 1024;
  }
  return maxSizeMb * 1024 * 1024;
}

export function isAutoPreviewEnabled(): boolean {
  const config = workspace.getConfiguration("iliazeus.vscode-ansi");
  return config.get<boolean>("autoPreview", true);
}

export interface AutoPreviewCheckInput {
  uri: Uri;
  languageId: string;
  hasAnsiEscapes: boolean;
  fileSizeBytes: number;
  maxFileSizeBytes: number;
  autoPreviewEnabled: boolean;
  rawModeUris: ReadonlySet<string>;
  redirectingUris: ReadonlySet<string>;
}

export function shouldAutoPreviewDocument(input: AutoPreviewCheckInput): boolean {
  if (!input.autoPreviewEnabled) {
    return false;
  }

  if (input.uri.scheme !== "file") {
    return false;
  }

  const uriKey = input.uri.toString();
  if (input.rawModeUris.has(uriKey) || input.redirectingUris.has(uriKey)) {
    return false;
  }

  if (input.fileSizeBytes > input.maxFileSizeBytes) {
    return false;
  }

  return input.languageId === "ansi" || input.hasAnsiEscapes;
}
