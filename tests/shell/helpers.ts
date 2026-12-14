import { createShell } from '../../src/shell/index.ts';
import type { Shell, ShellOptions } from '../../src/shell/index.ts';

export function opts(extra: Partial<ShellOptions> = {}): ShellOptions {
  return {
    hostname: 'test-box',
    user: 'operator',
    home: '/home/operator',
    fs: {
      home: {
        type: 'dir',
        owner: 'root',
        children: {
          operator: {
            type: 'dir',
            children: {
              'notes.txt': 'alpha\nbeta\ngamma\n',
              'my file.txt': 'spaced\n',
              '.hidden': 'secret\n',
              docs: { type: 'dir', children: { 'a.md': 'A\n', 'b.md': 'B\n' } },
            },
          },
        },
      },
      etc: { type: 'dir', owner: 'root', children: { hostname: 'test-box\n', shadow: { content: 'x\n', owner: 'root', mode: 0o600 } } },
      var: {
        type: 'dir',
        owner: 'root',
        children: {
          log: {
            type: 'dir',
            owner: 'root',
            children: {
              'app.log': { content: 'one\nERROR two\nthree\n', owner: 'root', follow: ['new line 1', 'new line 2'] },
              'sys.log': { content: 'TOKEN=1\nok\nTOKEN=2\n', owner: 'root' },
            },
          },
          secret: { type: 'dir', owner: 'root', mode: 0o700, children: { 'x.frag': { content: 'no\n', owner: 'root' } } },
        },
      },
      opt: { type: 'dir', owner: 'root', children: { 'b.frag': { content: 'yes\n', owner: 'root' } } },
    },
    processes: [
      { pid: 1, user: 'root', command: '/sbin/init', protected: true },
      { pid: 500, user: 'root', command: '/usr/bin/rootd --x', cpu: 1.5 },
      { pid: 600, user: 'operator', command: '/usr/bin/stubborn --loop', ignoresTerm: true, cpu: 90 },
      { pid: 700, user: 'operator', command: '/usr/bin/polite', cpu: 2 },
    ],
    ...extra,
  };
}

export function mk(extra: Partial<ShellOptions> = {}): Shell {
  return createShell(opts(extra));
}

export function out(sh: Shell, line: string): string {
  return sh.exec(line).output;
}
