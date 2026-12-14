import { describe, expect, it } from 'vitest';
import { mk, out } from './helpers.ts';

describe('parser & expansion', () => {
  it('handles quotes and escapes', () => {
    const sh = mk();
    expect(out(sh, `echo 'a  b' "c  d" e\\ f`)).toBe('a  b c  d e f');
    expect(out(sh, `echo "it's" 'say "hi"'`)).toBe(`it's say "hi"`);
    expect(out(sh, `echo '$HOME' "$HOME"`)).toBe('$HOME /home/operator');
    expect(out(sh, 'echo ""')).toBe('');
    expect(sh.exec('echo ""').code).toBe(0);
  });

  it('expands variables, $?, ~ and assignments', () => {
    const sh = mk();
    expect(out(sh, 'echo $USER ${HOME} $PWD')).toBe('operator /home/operator /home/operator');
    sh.exec('false');
    expect(out(sh, 'echo $?')).toBe('1');
    expect(out(sh, 'echo ~ ~/docs')).toBe('/home/operator /home/operator/docs');
    sh.exec('X=hello');
    expect(out(sh, 'echo $X world')).toBe('hello world');
    sh.exec('export Y=42');
    expect(out(sh, 'printenv Y')).toBe('42');
    expect(out(sh, 'echo ${NOPE:-fallback}')).toBe('fallback');
    expect(out(sh, 'echo $(whoami)')).toBe('operator');
  });

  it('globs against the vfs and keeps unmatched patterns', () => {
    const sh = mk();
    expect(out(sh, 'echo docs/*.md')).toBe('docs/a.md docs/b.md');
    expect(out(sh, 'echo *.txt')).toBe('my file.txt notes.txt');
    expect(out(sh, 'echo docs/[a].md')).toBe('docs/a.md');
    expect(out(sh, 'echo nothing*here')).toBe('nothing*here');
    expect(out(sh, 'echo "*.txt"')).toBe('*.txt');
  });

  it('pipes, sequencing, && and ||', () => {
    const sh = mk();
    expect(out(sh, 'cat notes.txt | grep a | wc -l')).toBe('3');
    expect(out(sh, 'echo a; echo b')).toBe('a\nb');
    expect(out(sh, 'false && echo no || echo yes')).toBe('yes');
    expect(out(sh, 'true && echo ok')).toBe('ok');
    expect(out(sh, 'ls nope || echo fallback')).toBe("ls: cannot access 'nope': No such file or directory\nfallback");
    expect(out(sh, 'echo hi # comment')).toBe('hi');
  });

  it('redirects', () => {
    const sh = mk();
    sh.exec('echo one > f.txt');
    sh.exec('echo two >> f.txt');
    expect(out(sh, 'cat f.txt')).toBe('one\ntwo');
    expect(out(sh, 'wc -l < f.txt')).toBe('2');
    expect(out(sh, 'ls nope 2>/dev/null')).toBe('');
    sh.exec('ls nope 2> err.txt');
    expect(out(sh, 'cat err.txt')).toContain('No such file');
    sh.exec('ls nope notes.txt > both.txt 2>&1');
    expect(out(sh, 'cat both.txt')).toBe("ls: cannot access 'nope': No such file or directory\nnotes.txt");
    sh.exec('ls nope &> all.txt');
    expect(out(sh, 'cat all.txt')).toContain('cannot access');
    expect(out(sh, 'echo x > /etc/forbidden')).toBe('bash: /etc/forbidden: Permission denied');
    expect(out(sh, 'echo gone > /dev/null')).toBe('');
    expect(out(sh, 'ls nope 2>&1 | wc -l')).toBe('1');
  });

  it('reports syntax errors like bash', () => {
    const sh = mk();
    expect(sh.exec('| ls')).toEqual({ output: "bash: syntax error near unexpected token `|'", code: 2 });
    expect(out(sh, 'ls >')).toBe("bash: syntax error near unexpected token `newline'");
    expect(out(sh, 'ls ;; ls')).toBe("bash: syntax error near unexpected token `;;'");
    expect(out(sh, 'echo "open')).toContain('unexpected EOF');
  });

  it('unknown commands and internal robustness', () => {
    const sh = mk();
    expect(sh.exec('foo')).toEqual({ output: 'bash: foo: command not found', code: 127 });
    expect(sh.exec('').output).toBe('');
  });
});
