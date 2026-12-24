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
  type Step = () => Promise<void>;
  /** Word's document as `OfficeJsQuotedText` sees it: the cursor, and one text put in at it. */
  const wordDocument = (steps: Step[]) => {
    const lines: string[] = [];
    const later = (name: string, ...args: unknown[]) => steps.push(async () => void (await page.wordCall(name, ...args)));
    const range: Record<string, unknown> = {
      insertText: (line: string) => (lines.splice(1, 0, line), range),
      insertBreak: () => undefined,
      expandTo: () => range,
      insertContentControl: () => {
        const control = { tag: '', title: '', getRange: () => ({ select: () => undefined }) };
        steps.push(async () => void (await page.wordCall('insertControl', control.tag, control.title, lines.join('\n'))));
        return control;
      },
      delete: () => undefined,
    };
    const loadAround = () => {
      const around = { isNullObject: true, tag: '' };
      steps.push(async () => {
        const tag = (await page.wordCall('tagAtCursor')) as string | null;
        Object.assign(around, { isNullObject: tag === null, tag: tag ?? '' });
      });
      return around;
    };
    /** One control of the body; its texts are read when Word is asked to, and changed at the sync. */
    const toControl = (tag: string, copy: number, text: string) => {
      const control: Record<string, unknown> = {
        text,
        getReviewedText: () => ({ value: text }),
        select: () => undefined,
        load: () => control,
        insertText: (line: string) => {
          later('assertEditable');
          later('replaceInControl', tag, String(copy), line);
        },
      };
      return control;
    };
    const getByTag = (tag: string) => {
      const collection: { items: object[] } = { items: [] };
      steps.push(async () => {
        const texts = (await page.wordCall('textsInControls', tag)) as string[];
        collection.items = texts.map((text, index) => toControl(tag, index + 1, text));
      });
      return { load: () => collection };
    };
    return {
      body: { contentControls: { getByTag } },
      getSelection: () => ({
        getRange: () => ({ parentContentControlOrNullObject: { load: loadAround } }),
        parentContentControlOrNullObject: { load: loadAround },
        contentControls: { load: () => ({ items: [] }) },
        insertText: (line: string) => {
          lines.splice(0, lines.length, line);
          later('assertEditable');
          return range;
        },
      }),
    };
  };
  page.Word = {
    run: async (work: (context: object) => Promise<unknown>) => {
      const steps: Step[] = [];
      const sync = async () => {
        for (const step of steps.splice(0)) await step();
      };
      return work({ document: wordDocument(steps), sync });
    },
  };
}
