import { AsyncLocalStorage } from 'node:async_hooks';

type RequestContextValue = { requestId: string };

const storage = new AsyncLocalStorage<RequestContextValue>();

export const requestContext = {
  run<T>(requestId: string, callback: () => T): T {
    return storage.run({ requestId }, callback);
  },
  getRequestId(): string | undefined {
    return storage.getStore()?.requestId;
  },
};
