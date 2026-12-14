import { describe, expect, it } from 'vitest';
import { mk, out } from './helpers.ts';

describe('find', () => {
  it('finds by name with path prefixes and reports unreadable dirs', () => {
    const sh = mk();
    const r = sh.exec('find / -name "*.frag"');
    expect(r.output).toContain('/opt/b.frag');
    expect(r.output).toContain('find: ‘/var/secret’: Permission denied');
    expect(r.code).toBe(1);
    expect(out(sh, 'find / -name "*.frag" 2>/dev/null')).toBe('/opt/b.frag');
    expect(out(sh, 'find docs')).toBe('docs\ndocs/a.md\ndocs/b.md');
    expect(out(sh, 'find . -maxdepth 1 -type d')).toBe('.\n./docs');
    expect(out(sh, 'find . -iname "A.MD"')).toBe('./docs/a.md');
    expect(out(sh, 'find nope')).toBe('find: ‘nope’: No such file or directory');
    expect(out(sh, 'find . -bogus')).toBe("find: unknown predicate `-bogus'");
    expect(out(sh, 'sudo find /var -name "*.frag"')).toBe('/var/secret/x.frag');
  });
});

describe('grep', () => {
  it('basic flags', () => {
    const sh = mk();
    expect(out(sh, 'grep beta notes.txt')).toBe('beta');
    expect(out(sh, 'grep -n a notes.txt')).toBe('1:alpha\n2:beta\n3:gamma');
    expect(out(sh, 'grep -c a notes.txt')).toBe('3');
    expect(out(sh, 'grep -v beta notes.txt')).toBe('alpha\ngamma');
    expect(out(sh, 'grep -i ALPHA notes.txt')).toBe('alpha');
    expect(out(sh, 'grep -o "a.p" notes.txt')).toBe('alp');
    expect(out(sh, "grep -E 'alpha|gamma' notes.txt")).toBe('alpha\ngamma');
    expect(out(sh, "grep 'alpha\\|gamma' notes.txt")).toBe('alpha\ngamma');
    expect(out(sh, 'grep -w bet notes.txt')).toBe('');
    expect(sh.exec('grep zzz notes.txt').code).toBe(1);
    expect(out(sh, 'grep x nope')).toBe('grep: nope: No such file or directory');
    expect(out(sh, 'grep x docs')).toBe('grep: docs: Is a directory');
    expect(out(sh, 'grep -l A docs/a.md docs/b.md')).toBe('docs/a.md');
    expect(out(sh, 'grep -A1 alpha notes.txt')).toBe('alpha\nbeta');
  });

  it('recursive with prefixes and pipes', () => {
    const sh = mk();
    expect(out(sh, 'grep -r TOKEN /var/log')).toBe('/var/log/sys.log:TOKEN=1\n/var/log/sys.log:TOKEN=2');
    expect(out(sh, 'grep -r TOKEN /var/log | tail -n 1')).toBe('/var/log/sys.log:TOKEN=2');
    expect(out(sh, 'grep -rn ERROR /var')).toContain('/var/log/app.log:2:ERROR two');
    expect(out(sh, 'grep -rn ERROR /var')).toContain('grep: /var/secret: Permission denied');
    expect(out(sh, 'cat notes.txt | grep a | wc -l')).toBe('3');
    expect(out(sh, 'cd docs && grep -r A')).toBe('a.md:A');
  });
});

describe('text tools', () => {
  it('head / tail', () => {
    const sh = mk();
    sh.exec('seq 20 > n.txt');
    expect(out(sh, 'head -n 2 n.txt')).toBe('1\n2');
    expect(out(sh, 'head -3 n.txt')).toBe('1\n2\n3');
    expect(out(sh, 'tail -n 2 n.txt')).toBe('19\n20');
    expect(out(sh, 'tail -1 n.txt')).toBe('20');
    expect(out(sh, 'tail -n +19 n.txt')).toBe('19\n20');
    expect(out(sh, 'head n.txt | wc -l')).toBe('10');
    expect(out(sh, 'head -n x n.txt')).toBe("head: invalid number of lines: ‘x’");
  });

  it('tail -f returns follow lines', () => {
    const sh = mk();
    const r = sh.exec('tail -f /var/log/app.log');
    expect(r.output).toBe('one\nERROR two\nthree');
    expect(r.follow).toEqual({ lines: ['new line 1', 'new line 2'], intervalMs: 700 });
    expect(sh.exec('tail -f notes.txt').follow).toEqual({ lines: [], intervalMs: 700 });
    expect(sh.exec('tail notes.txt').follow).toBeUndefined();
  });

  it('wc, sort, uniq, cut, tr, tee, xargs, seq, basename, dirname', () => {
    const sh = mk();
    expect(out(sh, 'wc notes.txt')).toBe(' 3  3 17 notes.txt');
    expect(out(sh, 'wc -l notes.txt')).toBe('3 notes.txt');
    expect(out(sh, 'wc -l notes.txt docs/a.md')).toBe('3 notes.txt\n1 docs/a.md\n4 total');
    expect(out(sh, 'echo hi there | wc')).toBe('      1       2       9');
    sh.exec('printf "b\\na\\nc\\na\\n" > l.txt');
    expect(out(sh, 'sort l.txt')).toBe('a\na\nb\nc');
    expect(out(sh, 'sort -r l.txt')).toBe('c\nb\na\na');
    expect(out(sh, 'sort -u l.txt')).toBe('a\nb\nc');
    expect(out(sh, 'sort l.txt | uniq -c')).toBe('      2 a\n      1 b\n      1 c');
    expect(out(sh, 'printf "10\\n9\\n100\\n" | sort -n')).toBe('9\n10\n100');
    expect(out(sh, 'echo a,b,c | cut -d, -f2')).toBe('b');
    expect(out(sh, 'echo abcdef | cut -c2-4')).toBe('bcd');
    expect(out(sh, 'echo hello | tr a-z A-Z')).toBe('HELLO');
    expect(out(sh, 'echo hello | tr -d l')).toBe('heo');
    expect(out(sh, 'echo saved | tee t.txt')).toBe('saved');
    expect(sh.fs.readFile('/home/operator/t.txt')).toBe('saved\n');
    expect(out(sh, 'echo docs/a.md docs/b.md | xargs cat')).toBe('A\nB');
    expect(out(sh, 'seq 3')).toBe('1\n2\n3');
    expect(out(sh, 'seq 2 2 6')).toBe('2\n4\n6');
    expect(out(sh, 'basename /a/b/c.txt .txt')).toBe('c');
    expect(out(sh, 'dirname /a/b/c.txt')).toBe('/a/b');
    expect(out(sh, 'echo -n x; echo y')).toBe('xy');
    expect(out(sh, 'echo -e "a\\tb"')).toBe('a\tb');
    expect(out(sh, 'printf "%s=%03d\\n" x 7')).toBe('x=007');
  });
});
