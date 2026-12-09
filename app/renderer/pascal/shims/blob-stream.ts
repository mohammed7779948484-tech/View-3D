/**
 * Stand-in for `blob-stream` 0.1.3 in Pascal's window. Pascal's floor-plan PDF export pipes pdfkit's browser
 * document into it (`raw.pipe(blobStream())`, then `stream.on('finish')` and `stream.toBlob(type)`). The real
 * package needs Node's `stream` and `util`, which a Next.js build polyfills and our Vite build does not ("util.inherits
 * is not a function"). pdfkit 0.20's browser `Readable.pipe` calls only `write(chunk)` (false = wait for 'drain') and
 * `end()`; this collects the chunks and makes the Blob, nothing else.
 */
type Listener = (...args: unknown[]) => void;

export class BlobStream {
  private readonly chunks: Uint8Array[] = [];
  private readonly listeners = new Map<string, Listener[]>();
  private blob: Blob | null = null;
  length = 0;

  write(chunk: Uint8Array | ArrayBuffer | ArrayLike<number>): boolean {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as ArrayBuffer);
    this.chunks.push(bytes);
    this.length += bytes.length;
    return true;
  }

  end(): void {
    this.emit('finish');
  }

  on(event: string, listener: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  once(event: string, listener: Listener): this {
    const wrapper: Listener = (...args) => {
      this.listeners.set(event, (this.listeners.get(event) ?? []).filter((l) => l !== wrapper));
      listener(...args);
    };
    return this.on(event, wrapper);
  }

  /** The whole stream as one Blob of `type` (the same Blob on every call). */
  toBlob(type?: string): Blob {
    this.blob ??= new Blob(this.chunks as BlobPart[], type === undefined ? {} : { type });
    return this.blob;
  }

  /** An object URL of the Blob, as the real package offers. */
  toBlobURL(type?: string): string {
    return URL.createObjectURL(this.toBlob(type));
  }

  private emit(event: string): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener();
  }
}

export default function blobStream(): BlobStream {
  return new BlobStream();
}
