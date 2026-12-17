import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";

import { hasAnsiEscapesInLines, shouldAutoPreviewDocument } from "../../autoPreview";
import { extensionId } from "../../extension";
import { PrettyAnsiContentProvider } from "../../PrettyAnsiContentProvider";

suite("Extension Test Suite", () => {
  test("hasAnsiEscapesInLines detects escapes within first 50 lines", () => {
    assert.strictEqual(hasAnsiEscapesInLines(["plain line", "\x1b[31mred\x1b[0m"]), true);

    const linesAt49 = Array.from({ length: 50 }, (_, i) => (i === 49 ? "\x1b[32mok" : "plain"));
    assert.strictEqual(hasAnsiEscapesInLines(linesAt49), true);

    const linesAt50 = Array.from({ length: 60 }, (_, i) => (i === 50 ? "\x1b[32mlate" : "plain"));
    assert.strictEqual(hasAnsiEscapesInLines(linesAt50), false);

    assert.strictEqual(hasAnsiEscapesInLines(["no escapes here", "still plain"]), false);
  });

  test("shouldAutoPreviewDocument enforces scheme, size, raw-mode, and detection rules", () => {
    const fileUri = vscode.Uri.file("/tmp/app.log");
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
        uri: vscode.Uri.file("/tmp/terminal-capture"),
        languageId: "plaintext",
      }),
      true
    );

    // .ans / ansi languageId even without hasAnsiEscapes flag
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        uri: vscode.Uri.file("/tmp/sample.ans"),
        languageId: "ansi",
        hasAnsiEscapes: false,
      }),
      true
    );

    // Non-file scheme rejected
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        uri: PrettyAnsiContentProvider.toProviderUri(fileUri),
      }),
      false
    );

    // Raw mode URI rejected (loop guard)
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        rawModeUris: new Set([fileUri.toString()]),
      }),
      false
    );

    // In-flight redirect rejected
    assert.strictEqual(
      shouldAutoPreviewDocument({
        ...baseInput,
        redirectingUris: new Set([fileUri.toString()]),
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

  test("Auto-redirects .log with ANSI escapes and toggles Raw / Edit cleanly", async function () {
    this.timeout(15000);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-ansi-test-"));
    const logPath = path.join(tmpDir, "build.log");
    fs.writeFileSync(logPath, "\x1b[32mPASS\x1b[0m all checks\n", "utf8");

    try {
      const doc = await vscode.workspace.openTextDocument(logPath);
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Active });

      // Wait briefly for async onDidChangeActiveTextEditor redirect
      await new Promise((resolve) => setTimeout(resolve, 1000));

      const activeAfterOpen = vscode.window.activeTextEditor?.document;
      assert.ok(activeAfterOpen, "Expected an active editor after opening ANSI log");
      assert.strictEqual(activeAfterOpen?.uri.scheme, PrettyAnsiContentProvider.scheme);
      assert.strictEqual(activeAfterOpen?.getText().trim(), "PASS all checks");

      // Toggle back to Raw / Edit
      await vscode.commands.executeCommand(`${extensionId}.showRaw`);
      await new Promise((resolve) => setTimeout(resolve, 500));

      const activeAfterRaw = vscode.window.activeTextEditor?.document;
      assert.ok(activeAfterRaw, "Expected an active editor after switching to raw");
      assert.strictEqual(activeAfterRaw?.uri.scheme, "file");
      assert.strictEqual(activeAfterRaw?.uri.fsPath, logPath);
    } finally {
      fs.unlinkSync(logPath);
      fs.rmdirSync(tmpDir);
    }
  });
});
