/**
 * Office.js for a browser tab: the calls the Axiome pane makes, answered by the test, which
 * holds the document (`WordWindow`). It stands in for Microsoft's script and nothing else: the
 * pane, its sign-in window and the server are the real ones.
 *
 * Runs in the page, so it can use nothing from this module's scope.
 */
export function fakeOffice(): void {
  type Done = (result: object) => void;
  const page = window as unknown as Record<string, unknown> & { wordCall: (...args: unknown[]) => Promise<unknown> };
  const answer = (done: Done, call: Promise<unknown>, toValue: (value: never) => unknown = (value) => value) =>
    void call.then(
      (value) => done({ status: 'succeeded', value: toValue(value as never) }),
      () => done({ status: 'failed', error: { code: 5001 } }),
    );
  const toFile = (bytes: number[]) => ({
    size: bytes.length,
    sliceCount: 1,
    getSliceAsync: (_index: number, done: Done) => done({ status: 'succeeded', value: { data: bytes } }),
    closeAsync: () => undefined,
  });
  const toPart = (xml: string) => ({
    getXmlAsync: (done: Done) => done({ status: 'succeeded', value: xml }),
    deleteAsync: (done: Done) => answer(done, page.wordCall('deleteXml', xml)),
  });
  const dialogHandlers: Record<string, (event: object) => void> = {};
  page.receiveDialogMessage = (event: object) => dialogHandlers.message?.(event);
  const dialog = {
    addEventHandler: (type: string, handler: (event: object) => void) => (dialogHandlers[type] = handler),
    close: () => void page.wordCall('closeDialog'),
  };
  const ui = {
    displayDialogAsync: (url: string, _size: object, done: Done) => {
      window.open(url, '_blank');
      done({ status: 'succeeded', value: dialog });
    },
    messageParent: (message: string) => void page.wordCall('messageParent', message, location.origin),
  };
  const customXmlParts = {
    getByNamespaceAsync: (namespace: string, done: Done) =>
      answer(done, page.wordCall('findXml', namespace), (found: string[]) => found.map(toPart)),
    addAsync: (xml: string, done: Done) => answer(done, page.wordCall('addXml', xml)),
  };
  const document = {
    url: 'https://share.example.com/report.docx',
    customXmlParts,
    getFileAsync: (_type: string, _options: object, done: Done) => answer(done, page.wordCall('file'), toFile),
  };
  page.Office = {
    HostType: { Word: 'Word' },
    EventType: { DialogMessageReceived: 'message', DialogEventReceived: 'closed' },
    AsyncResultStatus: { Succeeded: 'succeeded' },
    FileType: { Compressed: 'compressed' },
    onReady: async () => ({ host: 'Word' }),
    context: { document, ui, displayLanguage: 'en-US', requirements: { isSetSupported: () => true } },
  };
  page.Word = {};
}
