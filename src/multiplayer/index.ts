// Entry point of the lazily loaded online client (dynamic-imported from main.ts; never part of offline startup).
import './online.css';
import { getServer } from './config';
import type { OnlineHost } from './host';
import { OnlineHub } from './hub';

export type { OnlineHost } from './host';

export function openOnline(host: OnlineHost): OnlineHub {
  const hub = new OnlineHub(host, getServer());
  void hub.open();
  return hub;
}
