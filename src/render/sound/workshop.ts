import type { Wave } from "./dsp";
import { serve, type Order } from "./kitchen";

interface Job {
  order: Order;
  done: (waves: Wave[]) => void;
}

/** More than this does not help: the rest of the machine has a game to run. */
const HANDS = 2;

/**
 * Makes every sound and every note, in the order in which they were asked for, in threads of its own. Where a page is not
 * allowed threads, one at a time, between two frames.
 */
export class Workshop {
  private readonly queue: number[] = [];
  private readonly jobs = new Map<number, Job>();
  private idle: Worker[] = [];
  private hired = 0;
  private alone = false;
  private busy = false;
  private last = 0;

  constructor() {
    this.alone = typeof Worker === "undefined";
  }

  make(order: Order): Promise<Wave[]> {
    return new Promise((done) => {
      const id = ++this.last;
      this.jobs.set(id, { order, done });
      this.queue.push(id);
      this.next();
    });
  }

  private next(): void {
    if (this.alone) {
      void this.byHand();
      return;
    }
    if (this.queue.length === 0) return;
    const worker = this.idle.pop() ?? this.hire();
    if (!worker) return;
    const id = this.queue.shift()!;
    worker.postMessage({ id, order: this.jobs.get(id)!.order });
  }

  private hire(): Worker | null {
    if (this.hired >= HANDS) return null;
    try {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      this.hired += 1;
      worker.onmessage = ({ data }: MessageEvent<{ id: number; waves: Wave[] }>) => {
        this.jobs.get(data.id)?.done(data.waves);
        this.jobs.delete(data.id);
        this.idle.push(worker);
        this.next();
      };
      worker.onerror = () => this.giveUp();
      return worker;
    } catch {
      this.giveUp();
      return null;
    }
  }

  /** No threads here after all: whatever was handed out is taken back. */
  private giveUp(): void {
    if (this.alone) return;
    this.alone = true;
    for (const w of this.idle) w.terminate();
    this.idle = [];
    void this.byHand();
  }

  private async byHand(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    for (const [id, { order, done }] of this.jobs) {
      done(serve(order));
      this.jobs.delete(id);
      await new Promise((r) => setTimeout(r));
    }
    this.queue.length = 0;
    this.busy = false;
  }
}
