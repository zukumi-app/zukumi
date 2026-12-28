export class FakeTransfer {
  readonly parts = new Map<string, string>();
  readonly files: Blob[] = [];
  readonly items = { add: (each: Blob): number => this.files.push(each) };
  get types(): string[] {
    return [...this.parts.keys(), ...(this.files.length > 0 ? ['Files'] : [])];
  }
  getData(type: string): string {
    return this.parts.get(type) ?? '';
  }
  setData(type: string, value: string): void {
    this.parts.set(type, value);
  }
}
