// SPDX-License-Identifier: MPL-2.0
// Managed runtime installer and resolver for agent-vizard outside the plugin cache.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';

const NAME = 'agent-vizard';
const RUNTIME_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'LICENSE',
  'NOTICE.md',
  'src',
  'scripts',
  'vendor',
  'templates',
  '.claude-plugin/plugin.json',
];
const RECEIPT = 'managed-install.json';
const TEXT = /\.(?:[cm]?[jt]s|json|html|css|svg|txt|md|frag|glsl)$/;

export const managedHome = () =>
  resolve(process.env.AGENT_VIZARD_HOME || join(homedir(), '.agent-vizard'));

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const inside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
};

function canonical(p) {
  if (existsSync(p)) return realpathSync(p);
  const parent = dirname(p);
  if (parent === p) return p;
  return join(canonical(parent), basename(p));
}

function runtimeFiles(root) {
  const paths = [];
  function visit(name) {
    const fullPath = join(root, name);
    const stat = lstatSync(fullPath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Runtime source must not contain symlinks: ${fullPath}`);
    }
    if (stat.isDirectory()) {
      for (const child of readdirSync(fullPath).sort()) {
        visit(`${name}/${child}`);
      }
    } else if (stat.isFile()) {
      paths.push(name);
    }
  }
  for (const name of RUNTIME_FILES) visit(name);
  return paths;
}

export function describeSource(source) {
  source = realpathSync(source);
  const pkg = readJson(join(source, 'package.json'));
  if (pkg.name !== NAME || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(pkg.version)) {
    throw new Error(`Invalid ${NAME} package/version`);
  }
  const pluginPath = join(source, '.claude-plugin', 'plugin.json');
  if (existsSync(pluginPath)) {
    const plugin = readJson(pluginPath);
    if (plugin.name !== pkg.name || plugin.version !== pkg.version) {
      throw new Error('Plugin and CLI package version mismatch');
    }
  }
  const lock = readJson(join(source, 'package-lock.json'));
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) {
    throw new Error('Package and lockfile version mismatch');
  }
  const files = runtimeFiles(source);
  const hash = createHash('sha256');
  for (const name of files) {
    const bytes = readFileSync(join(source, name));
    const content = TEXT.test(name) ? bytes.toString('utf8').replaceAll('\r\n', '\n') : bytes;
    hash.update(name).update('\0').update(content).update('\0');
  }
  const fingerprint = hash.digest('hex');
  const key = `${pkg.version}-${fingerprint.slice(0, 16)}-${process.platform}-${process.arch}-${process.versions.modules}`;
  return { source, name: pkg.name, version: pkg.version, fingerprint, key, files };
}

function location(source, home) {
  const expected = describeSource(source);
  home = canonical(resolve(home));
  if (inside(expected.source, home) || inside(home, expected.source)) {
    throw new Error('Managed installation must be outside the plugin/checkout, in a separate directory');
  }
  const root = join(home, 'releases', expected.key);
  if (!inside(home, canonical(root))) {
    throw new Error('Managed release resolves outside its installation home');
  }
  return { ...expected, home, root, cli: join(root, 'scripts', 'vizard.mjs') };
}

export function resolveRuntime(source, { home = managedHome() } = {}) {
  const runtime = location(source, home);
  const receiptPath = join(runtime.root, RECEIPT);
  if (!existsSync(receiptPath)) {
    throw new Error(
      `Managed CLI ${runtime.version} is missing. Run the vizard-setup skill (node "${join(runtime.source, 'scripts', 'setup.js')}").`,
    );
  }
  const receipt = readJson(receiptPath);
  if (
    receipt.fingerprint !== runtime.fingerprint ||
    receipt.key !== runtime.key ||
    describeSource(runtime.root).fingerprint !== runtime.fingerprint
  ) {
    throw new Error(
      `Managed runtime modified or version mismatch at ${runtime.root}. Move this managed release aside and rerun vizard-setup.`,
    );
  }
  return runtime;
}

function npmCli() {
  const candidates = [
    process.env.npm_execpath,
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const entry of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    candidates.push(join(entry, 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  throw new Error('Unable to locate npm-cli.js for managed runtime installation');
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

function acquireLock(lockPath) {
  mkdirSync(dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
      closeSync(fd);
      return () => {
        try {
          unlinkSync(lockPath);
        } catch {
          // Ignore
        }
      };
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const info = readJson(lockPath);
        if (!isPidAlive(info.pid)) {
          unlinkSync(lockPath);
          continue;
        }
      } catch {
        // Lock file unreadable or concurrently removed
      }
      throw new Error(`Another agent-vizard setup is currently running (${lockPath})`);
    }
  }
  throw new Error(`Failed to acquire setup lock: ${lockPath}`);
}

export function installRuntime(source, { home = managedHome(), link = false } = {}) {
  const runtime = location(source, home);
  const releasesDir = join(runtime.home, 'releases');
  mkdirSync(releasesDir, { recursive: true });
  const releaseLock = acquireLock(join(runtime.home, 'install.lock'));
  let stageDir = null;
  try {
    try {
      const existing = resolveRuntime(source, { home });
      return { ...existing, installed: false };
    } catch {
      // Needs install
    }

    stageDir = mkdtempSync(join(releasesDir, '.install-'));
    for (const rel of runtime.files) {
      const dest = join(stageDir, rel);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(runtime.source, rel), dest);
    }

    const npm = npmCli();
    execFileSync(process.execPath, [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], {
      cwd: stageDir,
      stdio: 'inherit',
    });

    if (process.env.AGENT_VIZARD_SKIP_BROWSER_INSTALL !== '1') {
      const pwCli = join(stageDir, 'node_modules', 'playwright', 'cli.js');
      if (existsSync(pwCli)) {
        execFileSync(process.execPath, [pwCli, 'install', 'chromium'], {
          cwd: stageDir,
          stdio: 'inherit',
        });
      }
    }

    writeFileSync(
      join(stageDir, RECEIPT),
      JSON.stringify(
        {
          name: runtime.name,
          version: runtime.version,
          fingerprint: runtime.fingerprint,
          key: runtime.key,
          installedAt: new Date().toISOString(),
          node: process.versions.node,
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    if (existsSync(runtime.root)) {
      rmSync(runtime.root, { recursive: true, force: true });
    }
    renameSync(stageDir, runtime.root);
    stageDir = null;

    let linkWarning;
    if (link) {
      try {
        execFileSync(process.execPath, [npm, 'link', '--no-audit', '--no-fund'], {
          cwd: runtime.root,
          stdio: 'inherit',
        });
      } catch (err) {
        linkWarning = `npm link failed (CLI still works via run-managed.js): ${err.message}`;
      }
    }

    return { ...runtime, installed: true, ...(linkWarning ? { linkWarning } : {}) };
  } finally {
    if (stageDir && existsSync(stageDir)) {
      rmSync(stageDir, { recursive: true, force: true });
    }
    releaseLock();
  }
}

export function inspectInstallation(source, { home = managedHome() } = {}) {
  const runtime = location(source, home);
  try {
    resolveRuntime(source, { home });
    return {
      ok: true,
      name: runtime.name,
      cliVersion: runtime.version,
      runtimeRoot: runtime.root,
      cli: runtime.cli,
      fingerprint: runtime.fingerprint,
    };
  } catch (err) {
    return {
      ok: false,
      name: runtime.name,
      cliVersion: runtime.version,
      runtimeRoot: runtime.root,
      error: err.message,
      nextStep: `node "${join(runtime.source, 'scripts', 'setup.js')}"`,
    };
  }
}

export function pruneReleases(source, { home = managedHome(), dryRun = false } = {}) {
  const current = resolveRuntime(source, { home });
  const releasesDir = join(current.home, 'releases');
  const removed = [];
  if (!existsSync(releasesDir)) return { ok: true, dryRun, kept: current.key, removed };
  for (const entry of readdirSync(releasesDir)) {
    if (entry === current.key) continue;
    const full = join(releasesDir, entry);
    if (lstatSync(full).isSymbolicLink()) continue;
    removed.push(full);
    if (!dryRun) rmSync(full, { recursive: true, force: true });
  }
  return { ok: true, dryRun, kept: current.key, removed };
}
