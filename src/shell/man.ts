import type { ManEntry } from './types';

type Raw = [summary: string, synopsis: string, description: string[], examples: string[]];

/** Built-in manual pages: [summary, synopsis, description lines (options start with '-'), examples]. */
const RAW: Record<string, Raw> = {
  pwd: ['print name of current/working directory', 'pwd [OPTION]...', ['Print the full filename of the current working directory.'], ['pwd']],
  cd: [
    'change the shell working directory',
    'cd [DIR]',
    ['Change the current directory to DIR. Without DIR, change to $HOME.', '-       change to the previous directory ($OLDPWD)', '..      go up one level', '~       your home directory'],
    ['cd /var/log', 'cd ..', 'cd -', 'cd'],
  ],
  ls: [
    'list directory contents',
    'ls [OPTION]... [FILE]...',
    [
      'List information about the FILEs (the current directory by default).',
      '-a, --all             do not ignore entries starting with .',
      '-A, --almost-all      like -a, but without . and ..',
      '-l                    use a long listing format (permissions, owner, size, date)',
      '-h, --human-readable  with -l, print sizes like 1K 234M 2G',
      '-R, --recursive       list subdirectories recursively',
      '-t                    sort by modification time, newest first',
      '-r, --reverse         reverse order while sorting',
      '-S                    sort by file size, largest first',
      '-d, --directory       list directories themselves, not their contents',
      '-F, --classify        append indicator (one of */@) to entries',
      '-1                    list one file per line',
    ],
    ['ls -la', 'ls -lh /var/log', 'ls -R notes'],
  ],
  tree: [
    'list contents of directories in a tree-like format',
    'tree [-adf] [-L level] [DIRECTORY]...',
    ['Recursively list directories as an indented tree, followed by a count of directories and files.', '-a        show hidden files too', '-d        list directories only', '-L level  descend at most level directories deep', '-f        print the full path prefix for each file'],
    ['tree', 'tree -L 2 /srv', 'tree -a ~'],
  ],
  cat: [
    'concatenate files and print on the standard output',
    'cat [OPTION]... [FILE]...',
    ['Concatenate FILE(s) to standard output. With no FILE, or when FILE is -, read standard input.', '-n, --number        number all output lines', '-b, --number-nonblank  number nonempty output lines', '-E, --show-ends     display $ at end of each line', '-s, --squeeze-blank suppress repeated empty output lines'],
    ['cat README.txt', 'cat -n script.sh', 'cat a.txt b.txt > both.txt'],
  ],
  less: ['opposite of more (pager)', 'less [FILE]...', ['Display a file one screen at a time. On this console less prints the whole file like cat; use head, tail or grep for long files.'], ['less /var/log/syslog']],
  more: ['file perusal filter for crt viewing', 'more [FILE]...', ['Page through text. On this console more prints the whole file like cat.'], ['more notes.txt']],
  touch: [
    'change file timestamps or create empty files',
    'touch [OPTION]... FILE...',
    ['Update the modification time of each FILE to the current time. A FILE that does not exist is created empty.', '-c, --no-create  do not create any files'],
    ['touch notes.txt', 'touch a b c'],
  ],
  mkdir: [
    'make directories',
    'mkdir [OPTION]... DIRECTORY...',
    ['Create the DIRECTORY(ies), if they do not already exist.', '-p, --parents  no error if existing, make parent directories as needed', '-v, --verbose  print a message for each created directory', '-m, --mode=MODE  set file mode (as in chmod), not a=rwx - umask'],
    ['mkdir backup', 'mkdir -p /srv/data/2088/march'],
  ],
  rmdir: ['remove empty directories', 'rmdir [OPTION]... DIRECTORY...', ['Remove the DIRECTORY(ies), if they are empty. Use rm -r for directories with content.', '-v, --verbose  output a diagnostic for every directory processed'], ['rmdir old_logs']],
  rm: [
    'remove files or directories',
    'rm [OPTION]... [FILE]...',
    [
      'Remove (unlink) the FILE(s). There is no trash bin: removed files are gone.',
      '-f, --force      ignore nonexistent files, never prompt',
      '-r, -R, --recursive  remove directories and their contents recursively',
      '-d, --dir        remove empty directories',
      '-v, --verbose    explain what is being done',
      'Deleting requires write permission on the containing directory.',
    ],
    ['rm old.log', 'rm -r build/', 'sudo rm /var/crash/app.core'],
  ],
  cp: [
    'copy files and directories',
    'cp [OPTION]... SOURCE... DEST',
    ['Copy SOURCE to DEST, or multiple SOURCE(s) into directory DEST.', '-r, -R, --recursive  copy directories recursively', '-v, --verbose        explain what is being done', '-n, --no-clobber     do not overwrite an existing file', '-p                   preserve mode and ownership'],
    ['cp config.bak config', 'cp -r logs/ /tmp/logs_copy', 'cp a.txt b.txt backup/'],
  ],
  mv: [
    'move (rename) files',
    'mv [OPTION]... SOURCE... DEST',
    ['Rename SOURCE to DEST, or move SOURCE(s) to DIRECTORY. Renaming and moving are the same operation.', '-v, --verbose     explain what is being done', '-n, --no-clobber  do not overwrite an existing file'],
    ['mv draft.txt final.txt', 'mv *.log archive/'],
  ],
  ln: ['make links between files', 'ln [OPTION]... TARGET [LINK_NAME]', ['Create a link to TARGET with the name LINK_NAME.', '-s, --symbolic  make symbolic links instead of hard links', '-f, --force     remove existing destination files'], ['ln -s /var/log/syslog syslog']],
  chmod: [
    'change file mode bits',
    'chmod [OPTION]... MODE[,MODE]... FILE...',
    [
      'Change the permissions of each FILE. MODE is octal (755) or symbolic ([ugoa][+-=][rwxXst]).',
      'u = owner, g = group, o = others, a = all;  r = 4, w = 2, x = 1',
      '-R, --recursive  change files and directories recursively',
      '-v, --verbose    output a diagnostic for every file processed',
      'Only the owner of a file (or root) may change its mode.',
    ],
    ['chmod +x script.sh', 'chmod 644 notes.txt', 'chmod u+x,go-w tool', 'chmod -R a=r docs'],
  ],
  chown: [
    'change file owner and group',
    'chown [OPTION]... [OWNER][:[GROUP]] FILE...',
    ['Change the owner and/or group of each FILE. Only root may change ownership.', '-R, --recursive  operate on files and directories recursively', '-v, --verbose    output a diagnostic for every file processed'],
    ['sudo chown operator file.txt', 'sudo chown -R operator:operator /srv/data'],
  ],
  chgrp: ['change group ownership', 'chgrp [OPTION]... GROUP FILE...', ['Change the group of each FILE to GROUP. Only root may change ownership.', '-R, --recursive  operate recursively'], ['sudo chgrp operator file.txt']],
  stat: ['display file or file system status', 'stat [OPTION]... FILE...', ['Display detailed status: size, permissions (octal and symbolic), owner, group and timestamps.', '-c, --format=FORMAT  use FORMAT, e.g. %a (octal mode), %U (owner), %s (size), %n (name)'], ['stat notes.txt', "stat -c '%a %U %n' script.sh"]],
  file: ['determine file type', 'file [-b] FILE...', ['Classify each FILE by looking at its content: text, script, archive, executable, directory ...', '-b, --brief  do not prepend filenames to output lines'], ['file *', 'file /backup/core_backup.tar.gz']],
  echo: [
    'display a line of text',
    'echo [-neE] [STRING]...',
    ['Echo the STRING(s) to standard output.', '-n  do not output the trailing newline', '-e  enable interpretation of backslash escapes (\\n, \\t ...)', 'Combine with > or >> to write files.'],
    ['echo Hello', 'echo "MODE=manual" > mode.conf', 'echo "line 2" >> mode.conf', 'echo $HOME'],
  ],
  printf: ['format and print data', 'printf FORMAT [ARGUMENT]...', ['Print ARGUMENT(s) according to FORMAT. Supports %s %d %f %x %%, widths like %-10s and escapes like \\n.'], ["printf '%s=%d\\n' answer 42", "printf '%-8s|\\n' left"]],
  grep: [
    'print lines that match patterns',
    'grep [OPTION]... PATTERNS [FILE]...',
    [
      'Search for PATTERNS in each FILE (or standard input) and print matching lines.',
      '-i, --ignore-case     ignore case distinctions',
      '-n, --line-number     prefix each line with its line number',
      '-v, --invert-match    select non-matching lines',
      '-c, --count           print only a count of matching lines',
      '-l, --files-with-matches  print only names of files with matches',
      '-r, -R, --recursive   search directories recursively',
      '-E, --extended-regexp PATTERNS are extended regular expressions',
      '-w, --word-regexp     match only whole words',
      '-o, --only-matching   show only the matching part',
      '-A/-B/-C NUM          print NUM lines of context after/before/around',
    ],
    ['grep ERROR /var/log/syslog', 'grep -rn KEY /var/log', 'ps aux | grep cron', "grep -E 'WARN|ERROR' app.log"],
  ],
  egrep: ['print lines that match extended regular expressions', 'egrep [OPTION]... PATTERNS [FILE]...', ['Same as grep -E.'], ["egrep 'a|b' file"]],
  fgrep: ['print lines that match fixed strings', 'fgrep [OPTION]... STRINGS [FILE]...', ['Same as grep -F: patterns are plain strings, not regular expressions.'], ['fgrep "a.b" file']],
  head: ['output the first part of files', 'head [OPTION]... [FILE]...', ['Print the first 10 lines of each FILE (or standard input).', '-n, --lines=NUM  print the first NUM lines (-NUM works too)', '-c, --bytes=NUM  print the first NUM bytes'], ['head script.sh', 'head -n 3 /etc/os-release', 'ls -t | head -5']],
  tail: [
    'output the last part of files',
    'tail [OPTION]... [FILE]...',
    ['Print the last 10 lines of each FILE (or standard input).', '-n, --lines=NUM  output the last NUM lines; -n +NUM starts at line NUM', '-f, --follow     keep the file open and print new lines as they arrive (Ctrl+C to stop)', '-c, --bytes=NUM  output the last NUM bytes'],
    ['tail /var/log/syslog', 'tail -n 1 file', 'tail -f /var/log/app.log', 'grep ERR log | tail -n 3'],
  ],
  wc: ['print newline, word, and byte counts for each file', 'wc [OPTION]... [FILE]...', ['Print line, word and byte counts for each FILE, and a total line if more than one FILE is given.', '-l, --lines  print the newline counts', '-w, --words  print the word counts', '-c, --bytes  print the byte counts'], ['wc -l MANIFEST.txt', 'grep ERROR log | wc -l']],
  sort: [
    'sort lines of text files',
    'sort [OPTION]... [FILE]...',
    ['Write sorted concatenation of all FILE(s) to standard output.', '-r, --reverse  reverse the result of comparisons', '-n, --numeric-sort  compare according to numerical value', '-u, --unique   output only the first of equal lines', '-k, --key=N    sort by field N', '-t, --field-separator=SEP  use SEP as field separator', '-h  compare human readable numbers (2K 1G)'],
    ['sort names.txt', 'du -s * | sort -n', 'sort -t, -k2 data.csv'],
  ],
  uniq: ['report or omit repeated lines', 'uniq [OPTION]... [INPUT]', ['Filter adjacent matching lines (sort first!).', '-c, --count     prefix lines by the number of occurrences', '-d, --repeated  only print duplicate lines', '-u, --unique    only print unique lines'], ['sort access.log | uniq -c', 'sort list | uniq -d']],
  cut: ['remove sections from each line of files', 'cut OPTION... [FILE]...', ['Print selected parts of lines.', '-d, --delimiter=DELIM  use DELIM instead of TAB for field delimiter', '-f, --fields=LIST      select only these fields, e.g. 1,3 or 2-4', '-c, --characters=LIST  select only these characters'], ['cut -d, -f2 data.csv', 'cut -d: -f1 /etc/passwd', 'cut -c1-8 file']],
  tr: ['translate or delete characters', 'tr [OPTION]... SET1 [SET2]', ['Translate, squeeze and/or delete characters from standard input.', '-d, --delete  delete characters in SET1', '-s, --squeeze-repeats  replace repeated characters with one', 'Ranges (a-z) and classes ([:upper:]) are supported.'], ["echo hello | tr a-z A-Z", "tr -d '\\r' < win.txt"]],
  tee: ['read from standard input and write to standard output and files', 'tee [OPTION]... [FILE]...', ['Copy standard input to each FILE, and also to standard output.', '-a, --append  append to the given FILEs, do not overwrite'], ['ls | tee list.txt', 'echo x | sudo tee /root/file']],
  xargs: ['build and execute command lines from standard input', 'xargs [OPTION]... [COMMAND [INITIAL-ARGS]...]', ['Read items from standard input and run COMMAND with them as arguments (default: echo).', '-n MAX  use at most MAX arguments per command line', '-I R    replace R in INITIAL-ARGS with each input line'], ['find . -name "*.tmp" | xargs rm', 'cat hosts | xargs -n 1 echo host:']],
  seq: ['print a sequence of numbers', 'seq [OPTION]... [FIRST [INCREMENT]] LAST', ['Print numbers from FIRST to LAST, in steps of INCREMENT.', '-s, --separator=STRING  use STRING to separate numbers', '-w, --equal-width       equalize width by padding with leading zeroes'], ['seq 5', 'seq 0 10 100']],
  basename: ['strip directory and suffix from filenames', 'basename NAME [SUFFIX]', ['Print NAME with any leading directory components removed, and a trailing SUFFIX if given.'], ['basename /var/log/syslog', 'basename report.txt .txt']],
  dirname: ['strip last component from file name', 'dirname NAME...', ['Output each NAME with its last non-slash component removed.'], ['dirname /var/log/syslog']],
  find: [
    'search for files in a directory hierarchy',
    'find [PATH...] [EXPRESSION]',
    [
      'Walk the directory tree rooted at each PATH (default .) and print every file matching EXPRESSION.',
      '-name PATTERN   base name matches shell PATTERN (quote it: "*.log")',
      '-iname PATTERN  like -name, but case insensitive',
      '-type f|d|l     regular file, directory or symbolic link',
      '-maxdepth N     descend at most N levels',
      '-size [+-]N[kMG]  file size',
      '-user NAME      file is owned by NAME',
      '-exec CMD {} \\;  run CMD for each match',
      'Unreadable directories are reported on stderr; hide them with 2>/dev/null.',
    ],
    ['find / -name "*.conf"', 'find . -type d', 'find /var -size +100M 2>/dev/null'],
  ],
  ps: [
    'report a snapshot of the current processes',
    'ps [OPTIONS]',
    ['Without options, show only the processes of the current terminal.', 'aux  every process of every user, BSD style with %CPU, %MEM, STAT, COMMAND', '-ef  every process, full format with PPID', '-e, -A  every process, short format', '-u USER  processes of USER', 'The PID (second column of ps aux) identifies a process for kill.'],
    ['ps', 'ps aux', 'ps -ef | grep sshd', 'ps -u root'],
  ],
  top: ['display Linux processes', 'top [-b] [-n NUM]', ['Show system summary and the process list sorted by CPU usage. On this console top prints a single snapshot.'], ['top']],
  kill: [
    'send a signal to a process',
    'kill [-s SIGNAL | -SIGNAL] PID...',
    ['Send SIGNAL (default TERM, 15) to the processes with the given PIDs.', '-9, -KILL  force kill; cannot be caught or ignored', '-15, -TERM polite request to terminate (default)', '-l        list signal names', 'You may only signal your own processes unless you are root.'],
    ['kill 1234', 'kill -9 1234', 'sudo kill -TERM 42', 'kill -l'],
  ],
  killall: ['kill processes by name', 'killall [-SIGNAL] [-v] NAME...', ['Send a signal (default TERM) to all processes running NAME.', '-v  report if the signal was successfully sent', '-u USER  kill only processes of USER'], ['killall top', 'sudo killall -9 rogue']],
  pkill: ['signal processes based on name', 'pkill [-SIGNAL] [-f] [-u USER] PATTERN', ['Signal all processes whose name matches the regular expression PATTERN.', '-f  match against the full command line', '-x  require an exact name match'], ['pkill -9 miner', 'pkill -u operator sleep']],
  pgrep: ['look up processes based on name', 'pgrep [-l] [-a] [-f] [-u USER] PATTERN', ['Print the PIDs of processes whose name matches PATTERN.', '-l  list the process name as well', '-a  list the full command line', '-c  count matching processes'], ['pgrep sshd', 'pgrep -l d$']],
  df: ['report file system disk space usage', 'df [OPTION]... [FILE]...', ['Show size, used and available space of each mounted file system.', '-h, --human-readable  print sizes in powers of 1024 (e.g., 1023M, 20G)', '-T, --print-type      print file system type', 'With FILE, show only the file system containing FILE.'], ['df -h', 'df -h /var']],
  du: [
    'estimate file space usage',
    'du [OPTION]... [FILE]...',
    ['Summarize disk usage of each FILE, recursively for directories.', '-s, --summarize       display only a total for each argument', '-h, --human-readable  print sizes like 4.0K 12G', '-a, --all             write counts for all files, not just directories', '-d, --max-depth=N     print totals only N levels deep', '-c, --total           produce a grand total'],
    ['du -sh /var/*', 'du -h --max-depth=1 /srv', 'du -a notes'],
  ],
  free: ['display amount of free and used memory in the system', 'free [-h]', ['Display total, used and free physical memory and swap.', '-h, --human  show human-readable output'], ['free -h']],
  uptime: ['tell how long the system has been running', 'uptime [-p]', ['Show current time, uptime, number of users and load averages (1, 5, 15 minutes).', '-p, --pretty  show uptime in pretty format'], ['uptime']],
  whoami: ['print effective user name', 'whoami', ['Print the user name associated with the current effective user ID (root under sudo).'], ['whoami', 'sudo whoami']],
  id: ['print real and effective user and group IDs', 'id [OPTION]... [USER]', ['Print user and group information for USER, or the current user.', '-u  print only the user ID', '-G  print all group IDs', '-n  print names instead of numbers'], ['id', 'id root']],
  hostname: ['show the system\'s host name', 'hostname [-f] [-i]', ['Print the name of this host.', '-f  print the fully qualified domain name', '-i  print the network address'], ['hostname']],
  uname: ['print system information', 'uname [OPTION]...', ['Print certain system information. With no OPTION, same as -s.', '-a  print all information', '-r  print the kernel release', '-n  print the network node hostname', '-m  print the machine hardware name'], ['uname -a', 'uname -r']],
  date: ['print the system date and time', 'date [+FORMAT]', ['Display the current time. FORMAT controls the output: %Y year, %m month, %d day, %H:%M:%S time, %F date, %s epoch seconds.'], ['date', "date '+%Y-%m-%d %H:%M'"]],
  env: ['print environment or run a command in it', 'env [NAME=VALUE]... [COMMAND [ARG]...]', ['Print all environment variables, or run COMMAND.'], ['env', 'env | grep HOME']],
  printenv: ['print all or part of environment', 'printenv [VARIABLE]...', ['Print the values of the specified environment VARIABLE(s), or all of them.'], ['printenv HOME', 'printenv']],
  export: ['set export attribute for shell variables', 'export [NAME[=VALUE] ...]', ['Mark each NAME for export to child processes, optionally assigning VALUE. Without arguments list exported variables.'], ['export EDITOR=nano', 'export PATH="$PATH:$HOME/bin"']],
  unset: ['unset values of shell variables', 'unset NAME...', ['Remove each variable NAME from the environment.'], ['unset EDITOR']],
  which: ['locate a command', 'which [-a] COMMAND...', ['Print the full path of the executable that would run for each COMMAND. Shell builtins have no path.'], ['which ls', 'which systemctl']],
  type: ['display information about command type', 'type NAME...', ['Tell how each NAME would be interpreted: shell builtin, keyword or file on disk.'], ['type cd', 'type ls']],
  history: ['display the command history list', 'history [N] | history -c', ['List previously entered commands with line numbers. With N, list only the last N lines.', '-c  clear the history list', 'Use the arrow keys to recall earlier commands.'], ['history', 'history 5', 'history | grep chmod']],
  clear: ['clear the terminal screen', 'clear', ['Clear the terminal screen (Ctrl+L does the same in most terminals).'], ['clear']],
  exit: ['exit the shell', 'exit [N]', ['Exit the shell with status N. On this emergency console the session stays open; inside scripts exit ends the script.'], ['exit']],
  logout: ['exit a login shell', 'logout', ['Exit a login shell. On this emergency console the session stays open.'], ['logout']],
  true: ['do nothing, successfully', 'true', ['Exit with a status code indicating success (0).'], ['true && echo ok']],
  false: ['do nothing, unsuccessfully', 'false', ['Exit with a status code indicating failure (1).'], ['false || echo failed']],
  sleep: ['delay for a specified amount of time', 'sleep NUMBER[SUFFIX]...', ['Pause for NUMBER seconds (suffix m, h, d for minutes, hours, days).'], ['sleep 5']],
  man: ['an interface to the system reference manuals', 'man PAGE', ['Display the manual page for PAGE: NAME, SYNOPSIS, DESCRIPTION and EXAMPLES. Most commands also accept --help for a short usage summary.'], ['man ls', 'man chmod']],
  help: ['display information about available commands', 'help [COMMAND]', ['Without arguments list all available commands by category. With COMMAND, show its short usage.'], ['help', 'help cd']],
  nano: ['Nano\'s ANOther editor', 'nano [FILE]', ['Interactive editors are not available on this emergency console. Write files with redirection: echo "text" > file, append with >>.'], ['echo "MODE=auto" > mode.conf']],
  vim: ['Vi IMproved, a programmer\'s text editor', 'vim [FILE]', ['Interactive editors are not available on this emergency console. Write files with redirection: echo "text" > file, append with >>.'], ['echo "MODE=auto" > mode.conf']],
  sudo: [
    'execute a command as another user',
    'sudo [-l] [-k] COMMAND [ARG]...',
    ['Run a single COMMAND with root privileges. You are asked for YOUR password once; afterwards sudo remembers it for this session.', '-l  list the commands you are allowed to run', '-k  forget the cached credentials', 'Every sudo call is logged. Use it only for commands that need it.'],
    ['sudo kill -9 4242', 'sudo rm /var/crash/app.core', 'sudo systemctl restart nginx'],
  ],
  su: ['run a command with substitute user and group ID', 'su [USER]', ['Interactive root shells are disabled on this console. Use sudo COMMAND instead.'], ['sudo whoami']],
  bash: ['GNU Bourne-Again SHell', 'bash [FILE [ARG]...] | bash -c STRING', ['Run the shell script FILE (needs read permission only), or execute STRING with -c. Scripts started as ./FILE need the execute (x) permission.'], ['bash repair.sh', 'bash -c "echo hi"', './repair.sh']],
  sh: ['command interpreter (shell)', 'sh [FILE [ARG]...] | sh -c STRING', ['Run a shell script FILE, or execute STRING with -c.'], ['sh install.sh']],
  source: ['execute commands from a file in the current shell', 'source FILE [ARG]...', ['Read and execute the commands in FILE in the current shell (cd and variables persist). "." is a synonym.'], ['source env.sh', '. ./vars.sh']],
  tar: [
    'an archiving utility',
    'tar [-]{c|x|t}[zjvf] [ARCHIVE] [-C DIR] [FILE]...',
    [
      'Create, list or extract tar archives (optionally gzip/bzip2 compressed).',
      '-c, --create   create a new archive',
      '-x, --extract  extract files from an archive',
      '-t, --list     list the contents of an archive',
      '-z, --gzip     filter the archive through gzip (.tar.gz, .tgz)',
      '-v, --verbose  verbosely list files processed',
      '-f, --file=ARCHIVE  use archive file ARCHIVE',
      '-C, --directory=DIR  change to DIR before extracting/creating',
      'Memory aid: x-z-f = eXtract Zipped File.',
    ],
    ['tar -tf backup.tar.gz', 'tar -xzf backup.tar.gz -C /opt/app', 'tar -czvf logs.tgz /var/log/app'],
  ],
  unzip: ['list, test and extract compressed files in a ZIP archive', 'unzip [-l] [-o] [-d DIR] FILE[.zip]', ['Extract all files of a ZIP archive into the current directory.', '-l  list archive files (short format)', '-d DIR  extract files into DIR', '-n  never overwrite existing files', '-q  quiet mode'], ['unzip data.zip', 'unzip -l data.zip', 'unzip data.zip -d /tmp/data']],
  zip: ['package and compress (archive) files', 'zip [-r] ZIPFILE FILE...', ['Create a ZIP archive containing the given FILEs.', '-r  travel the directory structure recursively', '-q  quiet operation'], ['zip -r notes.zip notes/']],
  gzip: ['compress or expand files', 'gzip [-dkv] FILE...', ['Compress each FILE and replace it by FILE.gz.', '-d  decompress (same as gunzip)', '-k  keep (do not delete) input files', '-v  verbose'], ['gzip big.log', 'gzip -d big.log.gz']],
  gunzip: ['expand gzip-compressed files', 'gunzip [-k] FILE.gz...', ['Decompress FILE.gz and replace it by FILE (.tgz becomes .tar).'], ['gunzip big.log.gz', 'gunzip backup.tgz']],
};

const ALIASES: Record<string, string> = { dir: 'ls', vi: 'vim', emacs: 'nano', pico: 'nano', '.': 'source' };

export function builtinMan(name: string): ManEntry | null {
  const key = RAW[name] ? name : ALIASES[name];
  const r = key ? RAW[key] : undefined;
  if (!r) return null;
  return { name, summary: r[0], synopsis: r[1], description: r[2].join('\n'), examples: r[3] };
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (/^-/.test(para)) {
      out.push(para);
      continue;
    }
    let line = '';
    for (const w of para.split(/\s+/)) {
      if (line && line.length + 1 + w.length > width) {
        out.push(line);
        line = w;
      } else line = line ? line + ' ' + w : w;
    }
    out.push(line);
  }
  return out;
}

export function renderMan(e: ManEntry): string {
  const up = `${e.name.toUpperCase()}(1)`;
  const mid = e.name === 'sudo' || e.name === 'su' ? 'System Manager\'s Manual' : 'User Commands';
  const gap = Math.max(1, 78 - up.length * 2 - mid.length);
  const left = Math.floor(gap / 2);
  const lines = [
    `${up}${' '.repeat(left)}${mid}${' '.repeat(gap - left)}${up}`,
    '',
    'NAME',
    `       ${e.name} - ${e.summary}`,
    '',
    'SYNOPSIS',
    `       ${e.synopsis}`,
    '',
    'DESCRIPTION',
    ...wrap(e.description, 65).map((l) => '       ' + l),
  ];
  if (e.examples && e.examples.length) {
    lines.push('', 'EXAMPLES', ...e.examples.map((x) => '       ' + x));
  }
  lines.push('', `Facility 09 FacilityOS 9.4${' '.repeat(36)}March 2088${' '.repeat(5)}${up}`);
  return lines.join('\n');
}

export function renderUsage(e: ManEntry): string {
  const opts = e.description.split('\n').filter((l) => /^-/.test(l));
  const first = e.description.split('\n')[0];
  const lines = [`Usage: ${e.synopsis}`, first];
  if (opts.length) lines.push('', ...opts.map((o) => '  ' + o));
  lines.push('', `Full documentation: man ${e.name}`);
  return lines.join('\n');
}

export const HELP_CATEGORIES: Array<[string, string[]]> = [
  ['Navigation', ['pwd', 'cd', 'ls', 'tree']],
  ['Files', ['cat', 'less', 'head', 'tail', 'touch', 'mkdir', 'rmdir', 'cp', 'mv', 'rm', 'ln', 'file', 'stat']],
  ['Search & text', ['grep', 'find', 'wc', 'sort', 'uniq', 'cut', 'tr', 'tee', 'xargs', 'echo', 'printf', 'seq']],
  ['Permissions & users', ['chmod', 'chown', 'sudo', 'whoami', 'id']],
  ['Processes', ['ps', 'top', 'kill', 'killall', 'pkill', 'pgrep']],
  ['Archives', ['tar', 'unzip', 'zip', 'gzip', 'gunzip']],
  ['System', ['df', 'du', 'free', 'uptime', 'uname', 'hostname', 'date', 'env', 'export', 'which', 'history', 'clear', 'man', 'help']],
];
