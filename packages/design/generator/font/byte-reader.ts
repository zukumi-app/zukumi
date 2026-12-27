/** Reads the numbers of a font file one after the other. The first byte is the highest. */
export class ByteReader {
  position: number;
  readonly #bytes: Uint8Array;
  readonly #view: DataView;

  constructor(bytes: Uint8Array, position = 0) {
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.position = position;
  }

  at(position: number): ByteReader {
    return new ByteReader(this.#bytes, position);
  }

  uint8(): number {
    return this.#view.getUint8(this.#pass(1));
  }

  int8(): number {
    return this.#view.getInt8(this.#pass(1));
  }

  uint16(): number {
    return this.#view.getUint16(this.#pass(2));
  }

  int16(): number {
    return this.#view.getInt16(this.#pass(2));
  }

  uint32(): number {
    return this.#view.getUint32(this.#pass(4));
  }

  /** From -2 to 2. */
  fraction(): number {
    return this.int16() / 0x4000;
  }

  /** 16 bits before and 16 bits after the point. */
  fixed(): number {
    return this.#view.getInt32(this.#pass(4)) / 0x10000;
  }

  tag(): string {
    return String.fromCharCode(...this.bytes(4));
  }

  bytes(length: number): Uint8Array {
    const start = this.#pass(length);
    if (this.position > this.#bytes.length) throw new RangeError('The font ends too early.');
    return this.#bytes.subarray(start, this.position);
  }

  list<T>(length: number, read: () => T): T[] {
    return Array.from({ length }, read);
  }

  #pass(length: number): number {
    const start = this.position;
    this.position += length;
    return start;
  }
}
