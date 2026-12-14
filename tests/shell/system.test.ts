import { describe, expect, it } from 'vitest';
import type { CommandRecord } from '../../src/shell/index.ts';
import { createShell, restoreShell } from '../../src/shell/index.ts';
import { mk, opts, out } from './helpers.ts';

describe('sudo password flow', () => {
  it('prompts, accepts, continues the && chain and stays authenticated', () => {
    const sh = mk({ sudoPassword: 'pw' });
    const recs: CommandRecord[] = [];
    sh.on('command', (r) => recs.push(r));
    const r1 = sh.exec('echo before && sudo whoami && echo after');
    expect(r1).toEqual({ output: 'before', code: 0, prompt: { kind: 'password', text: '[sudo] password for operator: ' } });
    const r2 = sh.answerPrompt('pw');
    expect(r2).toEqual({ output: 'root\nafter', code: 0 });
    expect(recs.find((r) => r.name === 'whoami')).toMatchObject({ sudo: true, stdout: 'root', raw: 'echo before && sudo whoami && echo after' });
    expect(sh.exec('sudo whoami')).toEqual({ output: 'root', code: 0 });
    sh.exec('sudo -k');
    expect(sh.exec('sudo whoami').prompt).toBeDefined();
    sh.cancelPrompt();
    expect(sh.answerPrompt('pw').output).toBe('');
  });

  it('wrong password retries, three failures abort', () => {
    const sh = mk({ sudoPassword: 'pw' });
    sh.exec('sudo ls /var/secret && echo chained; echo always');
    const a = sh.answerPrompt('x');
    expect(a.output).toBe('Sorry, try again.');
    expect(a.prompt?.kind).toBe('password');
    sh.answerPrompt('y');
    const c = sh.answerPrompt('z');
    expect(c).toEqual({ output: 'sudo: 3 incorrect password attempts\nalways', code: 0 });
  });

  it('without a configured password sudo just runs; sudo -l lists rights', () => {
    const sh = mk();
    expect(out(sh, 'sudo cat /etc/shadow')).toBe('x');
    expect(out(sh, 'sudo -l')).toContain('(ALL : ALL) ALL');
    expect(out(sh, 'sudo nope')).toBe('sudo: nope: command not found');
    expect(out(sh, 'sudo')).toContain('usage: sudo');
  });
});

describe('archives', () => {
  const arch = {
    backup: {
      type: 'dir' as const,
      owner: 'root',
      children: {
        'core.tar.gz': {
          owner: 'root',
          content: 'gzip compressed data\n',
          archive: { core: { type: 'dir' as const, children: { 'a.conf': 'A=1\n', 'b.bin': { content: 'x', size: 2048 } } } },
        },
        'data.zip': { owner: 'root', archive: { stuff: { type: 'dir' as const, children: { 'one.txt': '1\n' } } } },
      },
    },
  };

  it('tar -t lists, -x extracts with -C, refuses without permission', () => {
    const sh = mk({ fs: { ...opts().fs, ...arch } });
    expect(out(sh, 'tar -tzf /backup/core.tar.gz')).toBe('core/\ncore/a.conf\ncore/b.bin');
    expect(out(sh, 'tar tvf /backup/core.tar.gz')).toMatch(/^drwxr-xr-x root\/root\s+0 \d{4}-\d\d-\d\d \d\d:\d\d core\/$/m);
    const fail = sh.exec('cd /backup && tar -xzf core.tar.gz');
    expect(fail.code).toBe(2);
    expect(fail.output).toContain('tar: core: Cannot mkdir: Permission denied');
    expect(fail.output).toContain('tar: Exiting with failure status due to previous errors');
    sh.exec('cd');
    expect(out(sh, 'tar -xzvf /backup/core.tar.gz -C /home/operator')).toBe('core/\ncore/a.conf\ncore/b.bin');
    expect(sh.fs.readFile('/home/operator/core/a.conf')).toBe('A=1\n');
    expect(sh.fs.stat('/home/operator/core/a.conf')?.owner).toBe('operator');
    expect(out(sh, 'tar xzf nope.tgz')).toBe('tar: nope.tgz: Cannot open: No such file or directory\ntar: Error is not recoverable: exiting now');
    expect(out(sh, 'tar -xf notes.txt')).toContain('This does not look like a tar archive');
    expect(out(sh, 'tar -xzf /backup/core.tar.gz -C /nope')).toContain('tar: /nope: Cannot open: No such file or directory');
  });

  it('tar -c creates archives that can be listed and extracted', () => {
    const sh = mk({ fs: { ...opts().fs, ...arch } });
    expect(sh.exec('tar -czf docs.tgz docs notes.txt').code).toBe(0);
    expect(out(sh, 'tar -tf docs.tgz')).toBe('docs/\ndocs/a.md\ndocs/b.md\nnotes.txt');
    sh.exec('mkdir x && tar -xf docs.tgz -C x');
    expect(sh.fs.readFile('/home/operator/x/docs/b.md')).toBe('B\n');
    expect(out(sh, 'tar -cf e.tar')).toContain('Cowardly refusing to create an empty archive');
    expect(out(sh, 'file docs.tgz')).toContain('gzip compressed data');
  });

  it('unzip -l and extraction with -d', () => {
    const sh = mk({ fs: { ...opts().fs, ...arch } });
    expect(out(sh, 'unzip -l /backup/data.zip')).toContain('stuff/one.txt');
    expect(out(sh, 'unzip /backup/data.zip -d out')).toBe('Archive:  /backup/data.zip\n   creating: out/\n   creating: stuff/\n  inflating: stuff/one.txt');
    expect(sh.fs.readFile('/home/operator/out/stuff/one.txt')).toBe('1\n');
    expect(out(sh, 'unzip missing')).toBe('unzip:  cannot find or open missing, missing.zip or missing.ZIP.');
  });
});

describe('df / du / misc system commands', () => {
  const disks = [
    { filesystem: '/dev/sda1', sizeKb: 41943040, usedKb: 22020096, mount: '/' },
    { filesystem: '/dev/sdb1', sizeKb: 20971520, usedKb: 20971520, mount: '/var' },
  ];

  it('df formats like GNU df and follows setDisks', () => {
    const sh = mk({ disks });
    expect(out(sh, 'df -h')).toBe(
      'Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        40G   21G   19G  53% /\n/dev/sdb1        20G   20G     0 100% /var',
    );
    expect(out(sh, 'df').split('\n')[0]).toBe('Filesystem     1K-blocks     Used Available Use% Mounted on');
    sh.setDisks([{ filesystem: '/dev/sdb1', sizeKb: 20971520, usedKb: 8388608, mount: '/var' }]);
    expect(out(sh, 'df -h /var/log')).toContain(' 8.0G   12G  40% /var');
  });

  it('du uses file sizes incl. size overrides and globs', () => {
    const sh = mk({
      fs: { var: { type: 'dir', children: { crash: { type: 'dir', children: { core: { content: 'x', size: 12 * 1024 ** 3 - 8192 } } }, log: { type: 'dir', children: { a: 'x' } } } } },
    });
    expect(out(sh, 'du -sh /var/*')).toBe('12G\t/var/crash\n8.0K\t/var/log');
    expect(out(sh, 'du -a /var/log')).toBe('4\t/var/log/a\n8\t/var/log');
    expect(out(sh, 'du nope')).toBe("du: cannot access 'nope': No such file or directory");
  });

  it('identity, env, history, help, man, editors, clear, exit', () => {
    const sh = mk();
    expect(out(sh, 'whoami')).toBe('operator');
    expect(out(sh, 'id')).toBe('uid=1000(operator) gid=1000(operator) groups=1000(operator),27(sudo),4(adm)');
    expect(out(sh, 'hostname')).toBe('test-box');
    expect(out(sh, 'uname -r')).toBe('6.8.0-facility09');
    expect(out(sh, 'date +%Y')).toBe('2088');
    expect(out(sh, 'which ls')).toBe('/usr/bin/ls');
    expect(sh.exec('which cd').code).toBe(1);
    expect(out(sh, 'type cd')).toBe('cd is a shell builtin');
    expect(out(sh, 'history').split('\n').pop()).toMatch(/^\s+\d+  history$/);
    expect(out(sh, 'man')).toBe("What manual page do you want?\nFor example, try 'man man'.");
    const man = out(sh, 'man ls');
    for (const s of ['NAME', 'SYNOPSIS', 'DESCRIPTION', 'EXAMPLES', 'ls - list directory contents']) expect(man).toContain(s);
    expect(out(sh, 'man nonsense')).toBe('No manual entry for nonsense');
    expect(out(sh, 'help')).toContain('Navigation:');
    expect(out(sh, 'nano x')).toContain('echo "text" > file');
    expect(sh.exec('clear')).toEqual({ output: '', code: 0, clear: true });
    expect(sh.exec('exit')).toEqual({ output: 'logout', code: 0 });
    expect(out(sh, 'free -h').split('\n')[0]).toContain('total');
    expect(out(sh, 'uptime')).toContain('load average');
  });

  it('every command has a man page and --help', () => {
    const sh = mk();
    for (const name of sh.commandNames()) {
      if (['true', 'false', 'echo', '.', 'sh', 'bash', 'nano', 'vi', 'vim', 'emacs', 'pico', 'logout', 'exit'].includes(name)) continue;
      const m = sh.exec(`man ${name}`);
      expect(m.code, name).toBe(0);
      const h = sh.exec(`${name} --help`);
      expect(h.output, name).toContain('Usage:');
    }
  });

  it('registered commands appear in names, man and completion', () => {
    const sh = mk();
    sh.registerCommand('airlock', ({ args, root }) => ({ output: `airlock ${args.join(' ')} root=${root}`, code: 0 }), {
      name: 'airlock',
      summary: 'control airlocks',
      synopsis: 'airlock open CODE',
      description: 'Opens things.',
      examples: ['airlock open 1234'],
    });
    expect(sh.commandNames()).toContain('airlock');
    expect(out(sh, 'airlock open 1')).toBe('airlock open 1 root=false');
    expect(out(sh, 'sudo airlock x')).toBe('airlock x root=true');
    expect(out(sh, 'man airlock')).toContain('airlock - control airlocks');
    expect(sh.complete('airl').line).toBe('airlock ');
    expect(out(sh, 'which airlock')).toBe('/usr/local/bin/airlock');
  });
});

describe('completion', () => {
  it('commands, paths, dirs only after cd, ambiguity', () => {
    const sh = mk();
    expect(sh.complete('pw')).toEqual({ line: 'pwd ', candidates: [] });
    expect(sh.complete('cat no')).toEqual({ line: 'cat notes.txt ', candidates: [] });
    expect(sh.complete('cd d')).toEqual({ line: 'cd docs/', candidates: [] });
    expect(sh.complete('cd ')).toEqual({ line: 'cd docs/', candidates: [] });
    expect(sh.complete('cat docs/')).toEqual({ line: 'cat docs/', candidates: ['a.md', 'b.md'] });
    expect(sh.complete('cat /var/l')).toEqual({ line: 'cat /var/log/', candidates: [] });
    expect(sh.complete('cat my')).toEqual({ line: 'cat my\\ file.txt ', candidates: [] });
    expect(sh.complete('cat .h')).toEqual({ line: 'cat .hidden ', candidates: [] });
    expect(sh.complete('ls | gre')).toEqual({ line: 'ls | grep ', candidates: [] });
    expect(sh.complete('true && wh').candidates).toEqual(['which', 'whoami']);
    expect(sh.complete('sudo kil').candidates).toEqual(['kill', 'killall']);
    expect(sh.complete('man chm')).toEqual({ line: 'man chmod ', candidates: [] });
    expect(sh.complete('cat zzz')).toEqual({ line: 'cat zzz', candidates: [] });
  });
});

describe('serialization', () => {
  it('roundtrips through JSON', () => {
    const sh = mk({ sudoPassword: 'pw' });
    sh.exec('mkdir -p a/b && echo data > a/b/f.txt && chmod 600 a/b/f.txt && cd a && X=1');
    sh.exec('export KEEP=yes');
    sh.exec('kill -9 600');
    sh.setDisks([{ filesystem: 'x', sizeKb: 10, usedKb: 5, mount: '/' }]);
    sh.fs.writeFile('/opt/p.sh', 'p', { program: 'prog', mode: 0o755 });
    const snap = JSON.parse(JSON.stringify(sh.serialize()));
    const r = restoreShell(opts({ sudoPassword: 'pw' }), snap);
    expect(r.cwd).toBe('/home/operator/a');
    expect(r.history).toEqual(sh.history);
    expect(r.fs.readFile('/home/operator/a/b/f.txt')).toBe('data\n');
    expect(r.fs.stat('/home/operator/a/b/f.txt')?.mode).toBe(0o600);
    expect(r.processes.map((p) => p.pid)).toEqual([1, 500, 700]);
    expect(r.exec('printenv KEEP').output).toBe('yes');
    expect(r.exec('df').output).toContain('x');
    expect(r.exec('cd -').output).toBe('/home/operator');
    let ran = false;
    r.registerProgram('prog', () => {
      ran = true;
      return { output: 'ok', code: 0 };
    });
    expect(r.exec('/opt/p.sh').output).toBe('ok');
    expect(ran).toBe(true);
    expect(r.exec('sudo whoami').prompt).toBeDefined();
  });

  it('falls back to a fresh shell on malformed snapshots', () => {
    const r = restoreShell(opts(), { fs: 'broken' });
    expect(r.cwd).toBe('/home/operator');
    expect(r.fs.isFile('/home/operator/notes.txt')).toBe(true);
    expect(createShell(opts()).serialize().history).toEqual([]);
  });
});

describe('events', () => {
  it('emits command records per pipeline stage and fs events', () => {
    const sh = mk();
    const recs: CommandRecord[] = [];
    const fsPaths: string[] = [];
    sh.on('command', (r) => recs.push(r));
    const off = sh.on('fs', (e) => fsPaths.push(e.path));
    sh.exec('cat notes.txt | grep beta');
    expect(recs.map((r) => [r.name, r.piped, r.stdout])).toEqual([
      ['cat', true, 'alpha\nbeta\ngamma'],
      ['grep', true, 'beta'],
    ]);
    expect(recs[0].raw).toBe('cat notes.txt | grep beta');
    expect(recs[0].cwd).toBe('/home/operator');
    sh.exec('nope');
    expect(recs[2]).toMatchObject({ name: 'nope', code: 127 });
    sh.exec('touch z.txt');
    expect(fsPaths).toContain('/home/operator/z.txt');
    off();
    sh.exec('touch y.txt');
    expect(fsPaths).not.toContain('/home/operator/y.txt');
  });
});
