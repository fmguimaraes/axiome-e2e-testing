/** The Word the pane runs in. */
export interface WordVersion {
  /** Its display language. */
  language: string;
  /** The newest `WordApi 1.x` it has. */
  wordApi: number;
  /** The program around the pane: Word, or another one of Office. */
  host: string;
  /** Office's reason for not opening the sign-in window; null when it opens. */
  dialogError: number | null;
  /** Word's search finds no words, as in text that it splits another way. */
  findsNothing?: boolean;
}

/**
 * Office.js for a browser tab: the calls the Axiome pane makes, answered by the test, which
 * holds the document (`WordWindow`). It stands in for Microsoft's script and nothing else: the
 * pane, its sign-in window and the server are the real ones.
 *
 * Runs in the page, so it can use nothing from this module's scope.
 */
export function fakeOffice({ language, wordApi, host, dialogError, findsNothing }: WordVersion): void {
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
      if (dialogError !== null) return done({ status: 'failed', error: { code: dialogError } });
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
  const isSetSupported = (set: string, version: string) => set !== 'WordApi' || Number(version.split('.')[1]) <= wordApi;
  page.Office = {
    HostType: { Word: 'Word' },
    EventType: { DialogMessageReceived: 'message', DialogEventReceived: 'closed' },
    AsyncResultStatus: { Succeeded: 'succeeded' },
    FileType: { Compressed: 'compressed' },
    onReady: async () => ({ host }),
    context: { document, ui, displayLanguage: language, requirements: { isSetSupported } },
  };
  type Step = () => Promise<void>;
  const typingListeners = new Set<() => unknown>();
  page.tellTyping = () => typingListeners.forEach((listener) => void listener());
  /** Word's document as `OfficeJsQuotedText` sees it: the cursor or a tag, and one text put in there. */
  const wordDocument = (steps: Step[]) => {
    const lines: string[] = [];
    const later = (name: string, ...args: unknown[]) => steps.push(async () => void (await page.wordCall(name, ...args)));
    const range: Record<string, unknown> = {
      insertText: (line: string) => (lines.splice(1, 0, line), range),
      insertBreak: () => undefined,
      expandTo: () => range,
      insertContentControl: () => {
        const control = { tag: '', title: '', getRange: () => ({ select: () => undefined }), delete: () => undefined };
        steps.push(async () => void (await page.wordCall('insertControl', control.tag, control.title, lines.join('\n'))));
        return control;
      },
      delete: () => undefined,
    };
    /** The control around the cursor, or around these words. */
    const loadAround = (words?: string) => {
      const around = { isNullObject: true, tag: '' };
      steps.push(async () => {
        const tag = (await (words === undefined ? page.wordCall('tagAtCursor') : page.wordCall('tagAround', words))) as string | null;
        Object.assign(around, { isNullObject: tag === null, tag: tag ?? '' });
      });
      return around;
    };
    type Around = { controls: { tag: string; text: string }[]; ids: number[]; around: string[] };
    const readControls = () => page.wordCall('controls') as Promise<Around>;
    /** A place between the controls: before the one with that number, or behind the last. */
    const toPlace = (number: () => number): object => ({
      number,
      expandTo: (other: { number: () => number }) => {
        const read = { text: '' };
        const load = () => {
          steps.push(async () => void (read.text = (await readControls()).around[other.number()]!));
          return read;
        };
        return { load };
      },
    });
    /** One control of the body, by its number there and among those with its tag. */
    const toControl = (id: number, tag: string, number: number, text: string) => {
      const control: Record<string, unknown> = {
        ...{ id, tag, text },
        getRange: (where: string) => toPlace(() => (where === 'Before' ? number : number + 1)),
        getReviewedText: () => {
          const read = { value: '' };
          steps.push(async () => void (read.value = (await readControls()).controls[number]!.text));
          return read;
        },
        select: () => later('selectControl', String(number)),
        load: () => {
          steps.push(async () => void (control.text = (await readControls()).controls[number]!.text));
          return control;
        },
        insertText: (line: string) => {
          later('assertEditable');
          later('replaceInControl', String(id), line);
        },
      };
      return control;
    };
    const loadControls = (wanted: (tag: string) => boolean) => {
      const collection: { items: object[] } = { items: [] };
      steps.push(async () => {
        const { controls, ids } = await readControls();
        const all = controls.map(({ tag, text }, number) => ({ tag, control: toControl(ids[number]!, tag, number, text) }));
        collection.items = all.filter(({ tag }) => wanted(tag)).map(({ control }) => control);
      });
      return collection;
    };
    const contentControls = {
      load: () => loadControls(() => true),
      getByTag: (tag: string) => ({ load: () => loadControls((other) => other === tag) }),
    };
    let last = 0;
    const bodyRange = (where: string) => {
      if (where === 'End') steps.push(async () => void (last = (await readControls()).controls.length));
      return toPlace(() => (where === 'Start' ? 0 : last));
    };
    /** A place Word's search found in a paragraph; only a tag is ever replaced this way. */
    const toFound = (at: number, paragraph: string, start: number, end: number): Record<string, unknown> => {
      const text = paragraph.slice(start, end);
      const found: Record<string, unknown> = {
        ...{ start, end, text },
        load: () => found,
        getReviewedText: () => ({ value: text }),
        expandTo: (other: { end: number }) => toFound(at, paragraph, start, other.end),
        select: () => later('select', text),
        parentContentControlOrNullObject: { load: () => loadAround(text) },
        insertText: (line: string) => {
          lines.splice(0, lines.length, line);
          later('assertEditable');
          later('takeOut', String(at), String(paragraph.slice(0, start).split(text).length), text);
          return range;
        },
      };
      return found;
    };
    const toParagraph = (text: string, at: number) => ({
      text,
      tableNestingLevel: 0,
      getReviewedText: () => ({ value: text }),
      select: () => later('select', text),
      search: (words: string) => {
        const items: object[] = [];
        if (findsNothing) return { load: () => ({ items }) };
        for (let from = text.indexOf(words); from >= 0; from = text.indexOf(words, from + words.length))
          items.push(toFound(at, text, from, from + words.length));
        return { load: () => ({ items }) };
      },
    });
    const loadParagraphs = () => {
      const collection: { items: object[] } = { items: [] };
      steps.push(async () => {
        collection.items = ((await page.wordCall('paragraphs')) as string[]).map(toParagraph);
      });
      return collection;
    };
    const event = (listeners: Set<() => unknown>) => ({
      add: (listener: () => unknown) => {
        listeners.add(listener);
        return { context: { sync: async () => undefined }, remove: () => listeners.delete(listener) };
      },
    });
    return {
      ...(isSetSupported('WordApi', '1.6') && {
        onParagraphChanged: event(typingListeners),
        onParagraphAdded: event(new Set()),
        onParagraphDeleted: event(new Set()),
      }),
      body: { contentControls, paragraphs: { load: loadParagraphs }, getRange: bodyRange },
      getSelection: () => ({
        getRange: () => ({ parentContentControlOrNullObject: { load: () => loadAround() } }),
        parentContentControlOrNullObject: { load: () => loadAround() },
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
