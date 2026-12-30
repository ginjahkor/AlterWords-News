// One place for the emulator addresses the tests call.
// The ports come from firebase.json ("emulators"), the same file `firebase emulators:start` reads,
// so a test can never point at a port the emulator is not running on (AW-25: the wake tests had 15001
// hardcoded while firebase.json says 5001). An env value overrides one port when a run needs another
// copy of the emulators: AW_FUNCTIONS_PORT, AW_FIRESTORE_PORT, AW_AUTH_PORT, AW_STORAGE_PORT.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const emu = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8')).emulators || {};

function port(name, envName) {
  const fromEnv = process.env[envName];
  if (fromEnv) {
    if (!/^\d+$/.test(fromEnv)) throw new Error(`${envName} must be a port number, got ${fromEnv}`);
    return Number(fromEnv);
  }
  const p = emu[name] && emu[name].port;
  if (!p) throw new Error(`firebase.json has no emulators.${name}.port`);
  return Number(p);
}

export const HOST = '127.0.0.1';
export const PROJECT = 'demo-alterwords';
export const FUNCTIONS_PORT = port('functions', 'AW_FUNCTIONS_PORT');
export const FIRESTORE_PORT = port('firestore', 'AW_FIRESTORE_PORT');
export const AUTH_PORT = port('auth', 'AW_AUTH_PORT');
export const STORAGE_PORT = port('storage', 'AW_STORAGE_PORT');

export const FUNCTIONS_ORIGIN = `http://${HOST}:${FUNCTIONS_PORT}`;
export const FIRESTORE_HOST = `${HOST}:${FIRESTORE_PORT}`;
export const FIRESTORE_ORIGIN = `http://${FIRESTORE_HOST}`;
export const AUTH_ORIGIN = `http://${HOST}:${AUTH_PORT}`;
export const STORAGE_ORIGIN = `http://${HOST}:${STORAGE_PORT}`;

// Functions base for a region, e.g. fnBase('africa-south1') -> http://127.0.0.1:5001/demo-alterwords/africa-south1
export const fnBase = (region = 'africa-south1') => `${FUNCTIONS_ORIGIN}/${PROJECT}/${region}`;
