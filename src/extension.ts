import {
  ExtensionContext,
  CancellationTokenSource,
  workspace,
  commands,
  window,
  ViewColumn,
  TextDocumentShowOptions,
  TextEditor,
  Uri,
} from "vscode";

import { AnsiDecorationProvider } from "./AnsiDecorationProvider";
import {
  documentHasAnsiEscapes,
  getMaxAutoPreviewSizeBytes,
  isAutoPreviewEnabled,
  shouldAutoPreviewDocument,
} from "./autoPreview";
import { EditorRedrawWatcher } from "./EditorRedrawWatcher";
import { PrettyAnsiContentProvider } from "./PrettyAnsiContentProvider";
import {
  executeRegisteredTextEditorDecorationProviders,
  registerTextEditorDecorationProvider,
} from "./TextEditorDecorationProvider";

export const extensionId = "iliazeus.vscode-ansi" as const;

interface TabLike {
  input?: unknown;
}

interface TabGroupLike {
  tabs: readonly TabLike[];
}

interface TabGroupsLike {
  all: readonly TabGroupLike[];
  close(tab: TabLike): Thenable<boolean>;
}

async function closeTabByUri(uri: Uri): Promise<void> {
  const tabGroups = (window as unknown as { tabGroups?: TabGroupsLike }).tabGroups;
  if (!tabGroups) {
    return;
  }

  const target = uri.toString();
  const tabsToClose: TabLike[] = [];

  for (const group of tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input as { uri?: Uri } | undefined;
      if (input?.uri?.toString() === target) {
        tabsToClose.push(tab);
      }
    }
  }

  for (const tab of tabsToClose) {
    await tabGroups.close(tab);
  }
}

export async function activate(context: ExtensionContext): Promise<void> {
  const editorRedrawWatcher = new EditorRedrawWatcher();
  context.subscriptions.push(editorRedrawWatcher);

  const prettyAnsiContentProvider = new PrettyAnsiContentProvider(editorRedrawWatcher);
  context.subscriptions.push(prettyAnsiContentProvider);

  context.subscriptions.push(
    workspace.registerTextDocumentContentProvider(PrettyAnsiContentProvider.scheme, prettyAnsiContentProvider)
  );

  const rawModeUris = new Set<string>();
  const redirectingUris = new Set<string>();

  const showPrettyForUri = async (actualUri: Uri, options?: TextDocumentShowOptions) => {
    if (actualUri.scheme === PrettyAnsiContentProvider.scheme) {
      return;
    }

    const uriKey = actualUri.toString();
    rawModeUris.delete(uriKey);

    const viewColumn = options?.viewColumn ?? ViewColumn.Active;
    const providerUri = PrettyAnsiContentProvider.toProviderUri(actualUri);

    redirectingUris.add(uriKey);
    try {
      await window.showTextDocument(providerUri, { ...options, viewColumn });
      if (viewColumn === ViewColumn.Active && actualUri.scheme === "file") {
        await closeTabByUri(actualUri);
      }
    } finally {
      redirectingUris.delete(uriKey);
    }
  };

  const showPretty = async (options?: TextDocumentShowOptions) => {
    const actualUri = window.activeTextEditor?.document.uri;

    if (!actualUri) {
      return;
    }

    await showPrettyForUri(actualUri, options);
  };

  const showRaw = async () => {
    const providerUri = window.activeTextEditor?.document.uri;

    if (!providerUri || providerUri.scheme !== PrettyAnsiContentProvider.scheme) {
      return;
    }

    const actualUri = PrettyAnsiContentProvider.toActualUri(providerUri);
    rawModeUris.add(actualUri.toString());

    await window.showTextDocument(actualUri, { viewColumn: ViewColumn.Active });
    await closeTabByUri(providerUri);
  };

  context.subscriptions.push(
    commands.registerCommand(`${extensionId}.showPretty`, () => showPretty({ viewColumn: ViewColumn.Active }))
  );
  context.subscriptions.push(
    commands.registerCommand(`${extensionId}.showPrettyToSide`, () => showPretty({ viewColumn: ViewColumn.Beside }))
  );
  context.subscriptions.push(commands.registerCommand(`${extensionId}.showRaw`, showRaw));

  const updatePreviewContextAndMaybeRedirect = async (editor: TextEditor | undefined) => {
    if (!editor) {
      await commands.executeCommand("setContext", `${extensionId}.canPreview`, false);
      return;
    }

    const { document } = editor;
    if (document.uri.scheme !== "file") {
      await commands.executeCommand("setContext", `${extensionId}.canPreview`, false);
      return;
    }

    let fileSizeBytes = 0;
    try {
      const stat = await workspace.fs.stat(document.uri);
      fileSizeBytes = stat.size;
    } catch {
      await commands.executeCommand("setContext", `${extensionId}.canPreview`, false);
      return;
    }

    const maxFileSizeBytes = getMaxAutoPreviewSizeBytes();
    const hasAnsi = document.languageId === "ansi" || (fileSizeBytes <= maxFileSizeBytes && documentHasAnsiEscapes(document));

    await commands.executeCommand("setContext", `${extensionId}.canPreview`, hasAnsi);

    if (
      shouldAutoPreviewDocument({
        uri: document.uri,
        languageId: document.languageId,
        hasAnsiEscapes: hasAnsi,
        fileSizeBytes,
        maxFileSizeBytes,
        autoPreviewEnabled: isAutoPreviewEnabled(),
        rawModeUris,
        redirectingUris,
      })
    ) {
      await showPrettyForUri(document.uri, { viewColumn: ViewColumn.Active });
    }
  };

  context.subscriptions.push(
    window.onDidChangeActiveTextEditor((editor) => {
      void updatePreviewContextAndMaybeRedirect(editor);
    })
  );

  context.subscriptions.push(
    workspace.onDidCloseTextDocument((document) => {
      rawModeUris.delete(document.uri.toString());
    })
  );

  void updatePreviewContextAndMaybeRedirect(window.activeTextEditor);

  const ansiDecorationProvider = new AnsiDecorationProvider();
  context.subscriptions.push(ansiDecorationProvider);

  context.subscriptions.push(registerTextEditorDecorationProvider(ansiDecorationProvider));

  context.subscriptions.push(
    editorRedrawWatcher.onEditorRedraw(async (editor) => {
      const tokenSource = new CancellationTokenSource();
      await executeRegisteredTextEditorDecorationProviders(editor, tokenSource.token);
      tokenSource.dispose();
    })
  );

  context.subscriptions.push(
    commands.registerTextEditorCommand(`${extensionId}.insertEscapeCharacter`, (editor, edit) => {
      edit.delete(editor.selection);
      edit.insert(editor.selection.end, "\x1b");
    })
  );
}

export function deactivate(): void {
  // sic
}
