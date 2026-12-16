import type { SiByteSink, SiReader } from './reader.js';
import type { SimulatedCard, SimulatedStation } from './simulator.js';

/**
 * Connects a `SiReader` to a `SimulatedStation` like a serial line: replies
 * are delivered asynchronously (next microtask), never re-entrantly.
 */
export class SimulatorLink implements SiByteSink {
  private reader: SiReader | null = null;
  private delivery: Promise<void> = Promise.resolve();

  constructor(
    readonly station: SimulatedStation,
    private readonly now: () => number
  ) {}

  attach(reader: SiReader): void {
    this.reader = reader;
  }

  write(bytes: Uint8Array): Promise<void> {
    return this.deliver(() => this.station.receive(bytes));
  }

  insertCard(card: SimulatedCard): Promise<void> {
    return this.deliver(() => this.station.insertCard(card));
  }

  removeCard(): Promise<void> {
    return this.deliver(() => this.station.removeCard());
  }

  /** Resolves once every queued reply was handed to the reader. */
  async idle(): Promise<void> {
    for (;;) {
      const current = this.delivery;
      await current;
      if (current === this.delivery) return;
    }
  }

  private deliver(produce: () => Uint8Array): Promise<void> {
    this.delivery = this.delivery.then(() => {
      const reply = produce();
      if (reply.length > 0 && this.reader) this.reader.receive(reply, this.now());
    });
    return this.delivery;
  }
}
