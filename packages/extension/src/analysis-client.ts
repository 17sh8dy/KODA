/** Main-thread side of the analysis worker: request/response over worker_threads messages. */
import { Worker } from "node:worker_threads";
import type { InitResult, InterpretResult, WorkerMessage, WorkerRequest } from "./worker/protocol.js";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Payload<T extends WorkerRequest["type"]> = Omit<Extract<WorkerRequest, { type: T }>, "id" | "type">;

export class AnalysisClient {
  readonly #worker: Worker;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #dead: Error | undefined;

  constructor(workerPath: string, onStatus: (text: string) => void) {
    this.#worker = new Worker(workerPath);
    this.#worker.on("message", (message: WorkerMessage) => {
      if ("type" in message) {
        onStatus(message.text);
        return;
      }
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error));
    });
    this.#worker.on("error", (error) => this.#failAll(error));
    this.#worker.on("exit", (code) => this.#failAll(new Error(`Analysis worker exited (${code})`)));
  }

  init(payload: Payload<"init">): Promise<InitResult> {
    return this.#request("init", payload) as Promise<InitResult>;
  }

  interpret(payload: Payload<"interpret">): Promise<InterpretResult> {
    return this.#request("interpret", payload) as Promise<InterpretResult>;
  }

  filesChanged(payload: Payload<"filesChanged">): Promise<unknown> {
    return this.#request("filesChanged", payload);
  }

  /** True once the worker has stopped; a new client is then needed. */
  get dead(): boolean {
    return this.#dead !== undefined;
  }

  dispose(): void {
    void this.#worker.terminate();
  }

  #request(type: WorkerRequest["type"], payload: object): Promise<unknown> {
    if (this.#dead) return Promise.reject(this.#dead);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#worker.postMessage({ id, type, ...payload });
    });
  }

  #failAll(error: Error): void {
    this.#dead = error;
    for (const p of this.#pending.values()) p.reject(error);
    this.#pending.clear();
  }
}
