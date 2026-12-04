// Removing what the app keeps in this browser.

/** Everything the app saves in localStorage starts with this. */
const PREFIX = 'atl.';
/** Lesson progress (tutorial/store/store.ts). */
const LESSONS_DB = 'atl-tutorial';
/** Settings that could stop the app from opening if damaged. Tests, goals and lessons are kept. */
const SETTINGS = ['atl.testConfig', 'atl.trackingOptions', 'atl.fingerCalibration', 'atl.plainView', 'atl.account'];

type Keys = Pick<Storage, 'length' | 'key' | 'removeItem'>;

export function deleteEverything(local: Keys = localStorage, db: Pick<IDBFactory, 'deleteDatabase'> = indexedDB) {
  const keys = Array.from({ length: local.length }, (_, i) => local.key(i));
  for (const k of keys) if (k?.startsWith(PREFIX)) local.removeItem(k);
  db.deleteDatabase(LESSONS_DB);
}

export function resetSettings(local: Pick<Storage, 'removeItem'> = localStorage) {
  for (const k of SETTINGS) local.removeItem(k);
}
