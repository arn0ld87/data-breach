import { describe, expect, it } from 'vitest';
import type { KillRecord } from '../../src/shell/index.ts';
import { mk, out } from './helpers.ts';

describe('ps / top', () => {
  it('ps without args shows only own tty processes', () => {
    const sh = mk();
    const lines = out(sh, 'ps').split('\n');
    expect(lines[0]).toBe('    PID TTY          TIME CMD');
    expect(lines.slice(1).map((l) => l.trim().split(/\s+/).pop())).toEqual(['bash', 'ps']);
  });

  it('ps aux / -ef / -u', () => {
    const sh = mk();
    const aux = out(sh, 'ps aux');
    expect(aux.split('\n')[0]).toBe('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
    expect(aux).toMatch(/^root\s+1\s+0\.0\s+0\.0\s+\d+\s+\d+ \?\s+S\s+03:12\s+\d+:\d\d \/sbin\/init$/m);
    expect(aux).toContain('/usr/bin/stubborn --loop');
    expect(aux).toContain('ps aux');
    expect(out(sh, 'ps -ef').split('\n')[0]).toBe('UID          PID    PPID  C STIME TTY          TIME CMD');
    const u = out(sh, 'ps -u root');
    expect(u).toContain('rootd');
    expect(u).not.toContain('stubborn');
    expect(out(sh, 'ps aux | grep stubborn')).toContain('600');
    expect(out(sh, 'top')).toMatch(/PID USER .*COMMAND\n\s+600 operator/);
  });
});

describe('kill', () => {
  it('kills own processes, honors ignoresTerm, protected and ownership', () => {
    const sh = mk();
    const kills: KillRecord[] = [];
    sh.on('kill', (k) => kills.push(k));
    expect(sh.exec('kill 600')).toEqual({ output: '', code: 0 });
    expect(sh.processes.some((p) => p.pid === 600)).toBe(true);
    expect(sh.exec('kill -9 600').code).toBe(0);
    expect(sh.processes.some((p) => p.pid === 600)).toBe(false);
    expect(kills).toEqual([{ pid: 600, name: 'stubborn', signal: 9 }]);
    expect(out(sh, 'kill -SIGTERM 700')).toBe('');
    expect(kills[1]).toEqual({ pid: 700, name: 'polite', signal: 15 });
    expect(sh.exec('kill 1234')).toEqual({ output: 'bash: kill: (1234) - No such process', code: 1 });
    expect(out(sh, 'kill 500')).toBe('bash: kill: (500) - Operation not permitted');
    expect(out(sh, 'kill -9 1')).toBe('bash: kill: (1) - Operation not permitted');
    expect(out(sh, 'kill abc')).toBe('bash: kill: abc: arguments must be process or job IDs');
    expect(out(sh, 'kill -l 9')).toBe('KILL');
    expect(out(sh, 'kill -s KILL 999')).toBe('bash: kill: (999) - No such process');
  });

  it('sudo kill, killall, pkill, pgrep', () => {
    const sh = mk();
    expect(out(sh, 'pgrep stubborn')).toBe('600');
    expect(out(sh, 'pgrep -l oot')).toBe('500 rootd');
    expect(out(sh, 'killall rootd')).toBe('rootd(500): Operation not permitted');
    expect(out(sh, 'sudo kill -9 1')).toBe('kill: (1) - Operation not permitted');
    expect(sh.exec('sudo kill 500').code).toBe(0);
    expect(sh.processes.some((p) => p.pid === 500)).toBe(false);
    expect(out(sh, 'killall nothing')).toBe('nothing: no process found');
    sh.exec('pkill -9 stubb');
    expect(sh.processes.some((p) => p.pid === 600)).toBe(false);
    sh.addProcess({ pid: 900, user: 'operator', command: '/bin/x' });
    expect(out(sh, 'pgrep -x x')).toBe('900');
    sh.removeProcess(900);
    expect(sh.exec('pgrep -x x').code).toBe(1);
  });
});
