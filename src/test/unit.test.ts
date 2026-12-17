import * as assert from "assert";
import Module = require("module");

const originalLoad = (Module as unknown as { _load: (request: string, parent: unknown, isMain: boolean) => unknown })
  ._load;

(Module as unknown as { _load: (request: string, parent: unknown, isMain: boolean) => unknown })._load = function (
  request: string,
  parent: unknown,
  isMain: boolean
) {
  if (request === "vscode") {
    return {
      Uri: {
        file: (fsPath: string) => ({
          scheme: "file",
          fsPath,
          path: fsPath,
          toString: () => `file://${fsPath}`,
        }),
        parse: (value: string) => ({
          scheme: value.split(":")[0],
          toString: () => value,
        }),
      },
      workspace: {
        getConfiguration: () => ({
          get: <T>(_key: string, defaultValue: T): T => defaultValue,
        }),
      },
    };
  }
  return originalLoad.apply(this, [request, parent, isMain]);
};

import { hasAnsiEscapesInLines, shouldAutoPreviewDocument } from "../autoPreview";

suite("ANSI Auto-Preview Unit Tests", () => {
  test("hasAnsiEscapesInLines detects escapes within first 50 lines", () => {
    assert.strictEqual(hasAnsiEscapesInLines(["plain line", "\x1b[31mred\x1b[0m"]), true);

    const linesAt49 = Array.from({ length: 50 }, (_, i) => (i === 49 ? "\x1b[32mok" : "plain"));
    assert.strictEqual(hasAnsiEscapesInLines(linesAt49), true);

    const linesAt50 = Array.from({ length: 60 }, (_, i) => (i === 50 ? "\x1b[32mlate" : "plain"));
    assert.strictEqual(hasAnsiEscapesInLines(linesAt50), false);

    assert.strictEqual(hasAnsiEscapesInLines(["no escapes here", "still plain"]), false);
  });

  test("shouldAutoPreviewDocument enforces scheme, size, raw-mode, and detection rules", () => {
    const fileUri = { scheme: "file", toString: () => "file:///tmp/app.log" } as never;
    const baseInput = {
      uri: fileUri,
      languageId: "log",
      hasAnsiEscapes: true,
      fileSizeBytes: 1024,
      maxFileSizeBytes: 5 * 1024 * 1024,
      autoPreviewEnabled: true,
      rawModeUris: new Set<string>(),
      redirectingUris: new Set<string>(),
    };

    assert.strictEqual(shouldAutoPreviewDocument(baseInput), true);

    // Extensionless file with ANSI escapes
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        uri: { scheme: "file", toString: () => "file:///tmp/terminal-capture" } as never,
        languageId: "plaintext",
      }),
      true
    );

    // .ans / ansi languageId even without hasAnsiEscapes flag
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        uri: { scheme: "file", toString: () => "file:///tmp/sample.ans" } as never,
        languageId: "ansi",
        hasAnsiEscapes: false,
      }),
      true
    );

    // Non-file scheme rejected
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        uri: { scheme: "iliazeus.vscode-ansi.pretty", toString: () => "iliazeus.vscode-ansi.pretty://show/..." } as never,
      }),
      false
    );

    // Raw mode URI rejected (loop guard)
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        rawModeUris: new Set(["file:///tmp/app.log"]),
      }),
      false
    );

    // In-flight redirect rejected
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        redirectingUris: new Set(["file:///tmp/app.log"]),
      }),
      false
    );

    // Oversized log rejected (> 5 MB)
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        fileSizeBytes: 5 * 1024 * 1024 + 1,
      }),
      false
    );

    // Disabled setting rejected
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        autoPreviewEnabled: false,
      }),
      false
    );
  });
});
