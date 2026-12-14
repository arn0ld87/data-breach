/**
 * CONTRACT for the virtual Linux shell engine. Pure TypeScript, no DOM access.
 * The game layer (src/game, src/ui) is written against exactly these types.
 * The implementation lives in src/shell/ and is exported from src/shell/index.ts:
 *
 *   export function createShell(options: ShellOptions): Shell
 *   export function restoreShell(options: ShellOptions, snapshot: ShellSnapshot): Shell
 *   export * from './types'
 */

/** Declarative file description used to build a filesystem. */
export interface FileSpec {
  type?: 'file';
  content?: string;
  /** Octal permission bits, e.g. 0o644 (default 0o644). */
  mode?: number;
  /** Default: the shell user. */
  owner?: string;
  group?: string;
  /**
   * Id of a program registered via Shell.registerProgram. When the file is executed
   * (./file, /abs/file, or `bash file` / `sh file`) and has a program id, the handler runs.
   * Executing via ./file requires an x bit, otherwise "Permission denied".
   * Files without program id but with content are interpreted line by line as a shell script.
   */
  program?: string;
  /** If set, this file is a tar/zip archive containing these entries (tar -x / unzip extract them). */
  archive?: Record<string, FsSpec | string>;
  /** Lines appended over time when followed with `tail -f`. */
  follow?: string[];
  /** Display size override in bytes (ls -l, du). Default: content length. */
  size?: number;
}

export interface DirSpec {
  type: 'dir';
  mode?: number; // default 0o755
  owner?: string;
  group?: string;
  children?: Record<string, FsSpec | string>;
}

/** A plain string is shorthand for a regular file with that content. */
export type FsSpec = FileSpec | DirSpec;

export interface ProcSpec {
  pid: number;
  user: string;
  /** Full command line shown in `ps aux` (first word's basename is the process name). */
  command: string;
  cpu?: number;
  mem?: number;
  tty?: string;
  stat?: string;
  /** If true the process ignores SIGTERM (plain `kill`) and only dies on SIGKILL (-9). */
  ignoresTerm?: boolean;
  /** If true, killing it is refused even for root ("Operation not permitted") — system-critical. */
  protected?: boolean;
}

export interface DiskSpec {
  filesystem: string;
  sizeKb: number;
  usedKb: number;
  mount: string;
}

export interface ShellOptions {
  hostname: string;
  user: string;
  /** Home directory, absolute path. Created if missing. Initial cwd. */
  home: string;
  /** Children of "/". */
  fs: Record<string, FsSpec | string>;
  processes?: ProcSpec[];
  disks?: DiskSpec[];
  /** Password accepted by `sudo`. If undefined, sudo works without a password. */
  sudoPassword?: string;
  env?: Record<string, string>;
}

export interface ExecResult {
  /** Everything the terminal should print (stdout + stderr, in order), without trailing newline. */
  output: string;
  /** Exit code of the last command. */
  code: number;
  /** `clear` was run: the terminal should wipe its screen. */
  clear?: boolean;
  /**
   * The shell needs input before it can continue (sudo password).
   * The UI must collect it (hidden) and call shell.answerPrompt(value).
   */
  prompt?: { kind: 'password'; text: string };
  /**
   * `tail -f`: the UI prints `output` first, then appends these lines one by one
   * every `intervalMs` until done or the user presses Ctrl+C.
   */
  follow?: { lines: string[]; intervalMs: number };
}

/** Emitted once per simple command that ran (each pipeline stage separately), after it finished. */
export interface CommandRecord {
  /** Command name as resolved, e.g. "ls", "grep", "./repair.sh" -> "./repair.sh". */
  name: string;
  /** Arguments after expansion (no command name). */
  args: string[];
  code: number;
  /** stdout produced by this command (before piping/redirecting). */
  stdout: string;
  /** True if run through sudo (as root). */
  sudo: boolean;
  /** True if this command was part of a pipeline with more than one stage. */
  piped: boolean;
  /** The complete raw input line. */
  raw: string;
  /** cwd (absolute) when the command started. */
  cwd: string;
}

export interface KillRecord {
  pid: number;
  /** Process name = basename of first word of the command line. */
  name: string;
  /** Numeric signal (15 default, 9 for -9/-KILL/-SIGKILL). */
  signal: number;
}

export interface ProgramRecord {
  id: string;
  /** Absolute path of the executed file. */
  path: string;
  args: string[];
  code: number;
}

export interface ShellEvents {
  command: CommandRecord;
  kill: KillRecord;
  program: ProgramRecord;
  /** Any filesystem mutation. */
  fs: { path: string };
}

export interface ProgramContext {
  shell: Shell;
  args: string[];
  /** True when running as root (sudo). */
  root: boolean;
  cwd: string;
  stdin: string;
}

export type ProgramHandler = (ctx: ProgramContext) => { output: string; code: number };

export interface StatInfo {
  type: 'file' | 'dir';
  mode: number;
  owner: string;
  group: string;
  size: number;
}

/** Read-only style helpers the game uses for win-condition checks (always root access, no permission checks). */
export interface VfsView {
  /** Resolve a path (absolute, relative to cwd, ~) to a normalized absolute path. */
  resolve(path: string, cwd?: string): string;
  exists(path: string): boolean;
  isDir(path: string): boolean;
  isFile(path: string): boolean;
  /** File content or null if missing / a directory. */
  readFile(path: string): string | null;
  stat(path: string): StatInfo | null;
  /** Child names of a directory (sorted), or [] if missing. */
  list(path: string): string[];
  /** Write/overwrite a file as the game (creates parents). */
  writeFile(path: string, content: string, spec?: Partial<FileSpec>): void;
  remove(path: string): void;
}

export interface Proc extends Required<Pick<ProcSpec, 'pid' | 'user' | 'command'>> {
  name: string;
  cpu: number;
  mem: number;
  tty: string;
  stat: string;
  ignoresTerm: boolean;
  protected: boolean;
}

/** JSON-serializable snapshot (fs tree, processes, cwd, history, env). */
export type ShellSnapshot = Record<string, unknown>;

export interface CompletionResult {
  /** The (possibly extended) input line. Equal to the input if nothing could be completed. */
  line: string;
  /** All candidates when ambiguous (to be listed like bash does on double-TAB), else []. */
  candidates: string[];
}

export interface ManEntry {
  name: string;
  /** One-line summary (NAME section). */
  summary: string;
  synopsis: string;
  description: string;
  examples?: string[];
}

export interface Shell {
  readonly hostname: string;
  readonly user: string;
  readonly home: string;
  /** Current working directory (absolute). */
  readonly cwd: string;
  /** Entered lines, oldest first. */
  readonly history: string[];
  readonly fs: VfsView;
  /** Live process table. */
  readonly processes: Proc[];

  /** Run one input line (supports ; && || | > >> < and quoting). Never throws. */
  exec(line: string): ExecResult;
  /** Answer a pending prompt (sudo password). */
  answerPrompt(input: string): ExecResult;
  /** Abort a pending prompt (Ctrl+C). */
  cancelPrompt(): void;
  /** Tab-completion at end of line: command names for the first word, paths otherwise. */
  complete(line: string): CompletionResult;
  /** e.g. "operator@storage-bay:~/logs$ " */
  getPrompt(): string;

  on<K extends keyof ShellEvents>(event: K, cb: (payload: ShellEvents[K]) => void): () => void;

  registerProgram(id: string, handler: ProgramHandler): void;
  /** Add or override a command (e.g. `systemctl`). */
  registerCommand(name: string, handler: ProgramHandler, man?: ManEntry): void;
  /** Names of all available commands (sorted). */
  commandNames(): string[];
  /** Spawn / remove processes from game code. */
  addProcess(spec: ProcSpec): void;
  removeProcess(pid: number): void;
  /** Replace the table shown by `df` (also part of the snapshot). */
  setDisks(disks: DiskSpec[]): void;

  serialize(): ShellSnapshot;
}
