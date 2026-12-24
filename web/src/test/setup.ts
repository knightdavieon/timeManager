import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';

afterEach(() => {
  cleanup();
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
});
