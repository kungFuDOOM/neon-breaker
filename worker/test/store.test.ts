import { describe, expect, it } from 'vitest';
import { Store } from '../src/store';
import { memorySql } from './sqlite';

describe('queue', () => {
  it('upserts and removes queue entries', () => {
    const s = new Store(memorySql());
    s.enqueue({ cid: 'a', since: 5 });
    s.enqueue({ cid: 'a', since: 6 });
    s.enqueue({ cid: 'b', since: 7 });
    expect(s.queueEntries()).toEqual([{ cid: 'a', since: 6 }, { cid: 'b', since: 7 }]);
    expect(s.dequeue('a')).toBe(true);
    expect(s.dequeue('a')).toBe(false);
  });
});

describe('rooms', () => {
  it('creates unique room codes and expires them', () => {
    const s = new Store(memorySql());
    expect(s.createRoom('ABCDE', 'a', 1000)).toBe(true);
    expect(s.createRoom('ABCDE', 'b', 1000)).toBe(false);
    expect(s.roomOf('a')).toBe('ABCDE');
    expect(s.oldestRoomCreated()).toBe(1000);
    expect(s.expiredRooms(1000 + 11 * 60 * 1000)).toEqual([{ code: 'ABCDE', hostCid: 'a' }]);
    expect(s.expiredRooms(1000 + 60 * 1000)).toHaveLength(0);
    s.deleteRoom('ABCDE');
    expect(s.getRoom('ABCDE')).toBeNull();
    expect(s.oldestRoomCreated()).toBeNull();
  });
});
