import { describe, expect, it } from 'vitest';
import { mk, out } from './helpers.ts';

describe('navigation', () => {
  it('pwd, cd, cd -, cd with no args, errors', () => {
    const sh = mk();
    expect(out(sh, 'pwd')).toBe('/home/operator');
    sh.exec('cd /var/log');
    expect(sh.cwd).toBe('/var/log');
    expect(sh.getPrompt()).toBe('operator@test-box:/var/log$ ');
    expect(out(sh, 'cd -')).toBe('/home/operator');
    sh.exec('cd docs/../docs//.');
    expect(sh.cwd).toBe('/home/operator/docs');
    expect(sh.getPrompt()).toBe('operator@test-box:~/docs$ ');
    sh.exec('cd');
    expect(sh.cwd).toBe('/home/operator');
    expect(sh.exec('cd nope')).toEqual({ output: 'bash: cd: nope: No such file or directory', code: 1 });
    expect(out(sh, 'cd notes.txt')).toBe('bash: cd: notes.txt: Not a directory');
    expect(out(sh, 'cd /var/secret')).toBe('bash: cd: /var/secret: Permission denied');
  });

  it('provides /dev/null, /tmp and the home dir', () => {
    const sh = mk({ fs: {} });
    expect(sh.fs.isDir('/home/operator')).toBe(true);
    expect(sh.fs.stat('/tmp')?.mode).toBe(0o1777);
    expect(sh.fs.exists('/dev/null')).toBe(true);
  });
});

describe('ls', () => {
  it('lists, hides dotfiles, -a, -l format', () => {
    const sh = mk();
    expect(out(sh, 'ls')).toBe('docs  my file.txt  notes.txt');
    expect(out(sh, 'ls -a')).toContain('.hidden');
    const l = out(sh, 'ls -l').split('\n');
    expect(l[0]).toMatch(/^total \d+$/);
    expect(l[1]).toMatch(/^drwxr-xr-x 2 operator operator 4096 Mar [ \d]\d \d\d:\d\d docs$/);
    expect(l[3]).toMatch(/^-rw-r--r-- 1 operator operator   17 .* notes\.txt$/);
    expect(out(sh, 'ls -la docs')).toContain(' ..');
    expect(out(sh, 'ls -1 docs')).toBe('a.md\nb.md');
    expect(out(sh, 'ls docs | cat')).toBe('a.md\nb.md');
    expect(out(sh, 'ls -d docs')).toBe('docs');
    expect(out(sh, 'ls -F')).toContain('docs/');
    expect(out(sh, 'ls -R docs')).toBe('docs:\na.md  b.md');
    expect(out(sh, 'ls docs notes.txt')).toBe('notes.txt\n\ndocs:\na.md  b.md');
  });

  it('errors and invalid options', () => {
    const sh = mk();
    expect(sh.exec('ls x')).toEqual({ output: "ls: cannot access 'x': No such file or directory", code: 2 });
    expect(out(sh, 'ls -z')).toBe("ls: invalid option -- 'z'\nTry 'ls --help' for more information.");
    expect(out(sh, 'ls /var/secret')).toBe("ls: cannot open directory '/var/secret': Permission denied");
    expect(out(sh, 'ls --help')).toContain('Usage: ls [OPTION]... [FILE]...');
  });

  it('-lh uses human sizes', () => {
    const sh = mk({ fs: { big: { content: '', size: 12 * 1024 ** 3 } } });
    expect(out(sh, 'ls -lh /big')).toMatch(/ 12G .* \/big$/);
  });
});

describe('file commands', () => {
  it('cat variants and errors', () => {
    const sh = mk();
    expect(out(sh, 'cat -n notes.txt')).toBe('     1\talpha\n     2\tbeta\n     3\tgamma');
    expect(out(sh, 'cat docs')).toBe('cat: docs: Is a directory');
    expect(out(sh, 'cat nope')).toBe('cat: nope: No such file or directory');
    expect(out(sh, 'cat /etc/shadow')).toBe('cat: /etc/shadow: Permission denied');
    expect(out(sh, '"cat" "my file.txt"')).toBe('spaced');
    expect(out(sh, 'echo piped | cat')).toBe('piped');
    expect(out(sh, 'less notes.txt | head -1')).toBe('alpha');
  });

  it('touch, mkdir -p -v, rmdir', () => {
    const sh = mk();
    sh.exec('touch new.txt');
    expect(sh.fs.isFile('/home/operator/new.txt')).toBe(true);
    expect(out(sh, 'mkdir docs')).toBe('mkdir: cannot create directory ‘docs’: File exists');
    expect(out(sh, 'mkdir a/b')).toBe('mkdir: cannot create directory ‘a/b’: No such file or directory');
    expect(out(sh, 'mkdir -pv a/b')).toBe("mkdir: created directory 'a'\nmkdir: created directory 'a/b'");
    expect(out(sh, 'mkdir /etc/x')).toBe('mkdir: cannot create directory ‘/etc/x’: Permission denied');
    expect(out(sh, 'rmdir a')).toBe("rmdir: failed to remove 'a': Directory not empty");
    expect(out(sh, 'touch /etc/x')).toBe("touch: cannot touch '/etc/x': Permission denied");
  });

  it('cp / mv / rm', () => {
    const sh = mk();
    expect(out(sh, 'cp docs d2')).toBe("cp: -r not specified; omitting directory 'docs'");
    sh.exec('cp -r docs d2');
    expect(sh.fs.list('/home/operator/d2')).toEqual(['a.md', 'b.md']);
    expect(out(sh, 'cp -v notes.txt docs')).toBe("'notes.txt' -> 'docs/notes.txt'");
    expect(out(sh, 'cp nope x')).toBe("cp: cannot stat 'nope': No such file or directory");
    expect(out(sh, 'cp notes.txt /etc/')).toBe("cp: cannot create regular file '/etc/notes.txt': Permission denied");
    expect(out(sh, 'cp a b c')).toBe("cp: cannot stat 'a': No such file or directory\ncp: cannot stat 'b': No such file or directory".slice(0, 0) + "cp: target 'c' is not a directory");
    sh.exec('mv notes.txt renamed.txt');
    expect(sh.fs.exists('/home/operator/renamed.txt')).toBe(true);
    sh.exec('mv renamed.txt docs/');
    expect(sh.fs.exists('/home/operator/docs/renamed.txt')).toBe(true);
    expect(out(sh, 'mv /etc/hostname .')).toBe("mv: cannot move '/etc/hostname' to './hostname': Permission denied");
    expect(out(sh, 'rm d2')).toBe("rm: cannot remove 'd2': Is a directory");
    expect(out(sh, 'rm -rv d2')).toBe("removed 'd2/a.md'\nremoved 'd2/b.md'\nremoved directory 'd2'");
    expect(out(sh, 'rm nope')).toBe("rm: cannot remove 'nope': No such file or directory");
    expect(sh.exec('rm -f nope').code).toBe(0);
    expect(out(sh, 'rm /etc/hostname')).toBe("rm: cannot remove '/etc/hostname': Permission denied");
    expect(out(sh, 'rm -rf /')).toContain("it is dangerous to operate recursively on '/'");
    expect(out(sh, 'sudo rm /etc/hostname')).toBe('');
    expect(sh.fs.exists('/etc/hostname')).toBe(false);
  });

  it('ln -s, stat, file, tree', () => {
    const sh = mk();
    sh.exec('ln -s /var/log logs');
    expect(out(sh, 'ls logs')).toBe('app.log  sys.log');
    expect(out(sh, 'stat notes.txt')).toContain('Access: (0644/-rw-r--r--)  Uid: ( 1000/operator');
    expect(out(sh, 'file notes.txt docs')).toBe('notes.txt: ASCII text\ndocs: directory');
    expect(out(sh, 'tree docs')).toBe('docs\n├── a.md\n└── b.md\n\n0 directories, 2 files');
    expect(out(sh, 'tree -L 1')).toContain('└── notes.txt');
  });
});

describe('chmod and execution', () => {
  it('octal and symbolic modes', () => {
    const sh = mk();
    sh.exec('chmod 755 notes.txt');
    expect(sh.fs.stat('notes.txt')?.mode).toBe(0o755);
    sh.exec('chmod go-w,a-x notes.txt');
    expect(sh.fs.stat('notes.txt')?.mode).toBe(0o644);
    sh.exec('chmod u+x notes.txt');
    expect(sh.fs.stat('notes.txt')?.mode).toBe(0o744);
    sh.exec('chmod a=r notes.txt');
    expect(sh.fs.stat('notes.txt')?.mode).toBe(0o444);
    sh.exec('chmod -R 700 docs');
    expect(sh.fs.stat('docs/a.md')?.mode).toBe(0o700);
    expect(out(sh, 'chmod 777 /etc/shadow')).toBe("chmod: changing permissions of '/etc/shadow': Operation not permitted");
    expect(out(sh, 'chmod xyz notes.txt')).toContain('chmod: invalid mode: ‘xyz’');
    expect(out(sh, 'chmod +x nope')).toBe("chmod: cannot access 'nope': No such file or directory");
    expect(out(sh, 'chown root notes.txt')).toBe("chown: changing ownership of 'notes.txt': Operation not permitted");
    sh.exec('sudo chown root notes.txt');
    expect(sh.fs.stat('notes.txt')?.owner).toBe('root');
  });

  it('runs a registered program only with the x bit', () => {
    const sh = mk();
    const events: string[] = [];
    sh.on('program', (p) => events.push(`${p.id}:${p.path}:${p.code}`));
    sh.registerProgram('fixer', ({ args }) => ({ output: `fixed ${args.join(',')}`, code: 0 }));
    sh.fs.writeFile('/home/operator/fix.sh', '#!/bin/bash\necho nope\n', { program: 'fixer' });
    expect(sh.exec('./fix.sh')).toEqual({ output: 'bash: ./fix.sh: Permission denied', code: 126 });
    sh.exec('chmod +x fix.sh');
    expect(out(sh, './fix.sh a b')).toBe('fixed a,b');
    expect(out(sh, '/home/operator/fix.sh')).toBe('fixed ');
    expect(events).toEqual(['fixer:/home/operator/fix.sh:0', 'fixer:/home/operator/fix.sh:0']);
    expect(out(sh, './missing.sh')).toBe('bash: ./missing.sh: No such file or directory');
  });

  it('interprets plain scripts (bash file, ./file, source)', () => {
    const sh = mk();
    sh.exec(`echo '#!/bin/bash' > s.sh`);
    sh.exec(`echo '# comment' >> s.sh`);
    sh.exec(`echo 'set -e' >> s.sh`);
    sh.exec(`echo 'echo first $1' >> s.sh`);
    sh.exec(`echo 'cd /tmp' >> s.sh`);
    sh.exec(`echo 'echo second' >> s.sh`);
    expect(out(sh, 'bash s.sh X')).toBe('first X\nsecond');
    expect(sh.cwd).toBe('/home/operator');
    sh.exec('chmod +x s.sh');
    expect(out(sh, './s.sh Y | grep first')).toBe('first Y');
    sh.exec('source s.sh');
    expect(sh.cwd).toBe('/tmp');
  });

  it('guards against script recursion', () => {
    const sh = mk();
    sh.fs.writeFile('/home/operator/loop.sh', 'bash /home/operator/loop.sh\n');
    const r = sh.exec('bash loop.sh');
    expect(r.output).toContain('maximum script nesting level exceeded');
  });
});
