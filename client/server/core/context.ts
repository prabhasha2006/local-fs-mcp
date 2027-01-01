import { AsyncLocalStorage } from 'node:async_hooks';

const relayed = new AsyncLocalStorage<true>();

export const viaRelay = () => relayed.getStore() === true;
export const runRelayed = <T>(task: () => T) => relayed.run(true, task);
