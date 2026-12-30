#!/usr/bin/env node
import * as v2OnlyResolution from './snapshot/v2-only-resolution.mts';
import * as root from './snapshot/root-exports.mts';

type SnapshotMode = 'check' | 'write';

interface SnapshotFamily {
  FAMILY: string;
  DESCRIPTION: string;
  ON_DRIFT: readonly string[];
  run(options: { mode: SnapshotMode }): { code: number };
}

interface SnapshotArgs {
  all: boolean;
  family: string | null;
  mode: SnapshotMode;
  help?: boolean;
  invalid?: boolean;
}

const FAMILIES: readonly SnapshotFamily[] = [v2OnlyResolution, root];
const FAMILY_BY_NAME = new Map(FAMILIES.map((m) => [m.FAMILY, m]));

function printUsage() {
  console.error('Usage:');
  console.error('  node tests/consumer-typecheck/snapshot.mts --all --check');
  console.error('  node tests/consumer-typecheck/snapshot.mts --all --write');
  console.error('  node tests/consumer-typecheck/snapshot.mts --family <name> --check');
  console.error('  node tests/consumer-typecheck/snapshot.mts --family <name> --write');
  console.error('');
  console.error('Families:');
  for (const m of FAMILIES) {
    console.error(`  ${m.FAMILY.padEnd(24)} ${m.DESCRIPTION}`);
  }
  console.error('');
  console.error('--check (default) exits non-zero on drift; --write regenerates the snapshots in place.');
  for (const m of FAMILIES) {
    console.error('');
    printOnDrift(m);
  }
}

function printOnDrift(m: SnapshotFamily): void {
  console.error(`When [${m.FAMILY}] fails:`);
  for (const line of m.ON_DRIFT) console.error(`  - ${line}`);
}

function parseArgs(argv: string[]): SnapshotArgs {
  const args: SnapshotArgs = { all: false, family: null, mode: 'check' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') args.all = true;
    else if (a === '--family') args.family = argv[++i];
    else if (a === '--check') args.mode = 'check';
    else if (a === '--write') args.mode = 'write';
    else if (a === '-h' || a === '--help') args.help = true;
    else {
      console.error(`Unknown argument: ${a}`);
      args.invalid = true;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help || args.invalid) {
    printUsage();
    process.exit(args.invalid ? 2 : 0);
  }

  if (args.all && args.family) {
    console.error('--all and --family are mutually exclusive.');
    printUsage();
    process.exit(2);
  }

  if (!args.all && !args.family) {
    console.error('Specify either --all or --family <name>.');
    printUsage();
    process.exit(2);
  }

  const selected = args.family === null ? undefined : FAMILY_BY_NAME.get(args.family);
  const targets = args.all ? FAMILIES : selected ? [selected] : [];

  if (args.family && targets.length === 0) {
    console.error(`Unknown family: ${args.family}`);
    printUsage();
    process.exit(2);
  }

  let exitCode = 0;
  for (const mod of targets) {
    console.log(`\n=== [${mod.FAMILY}] ${mod.DESCRIPTION} ===`);
    const { code } = mod.run({ mode: args.mode });
    if (code !== 0) {
      exitCode = code;
      if (args.mode === 'check') {
        console.error('');
        printOnDrift(mod);
      }
    }
  }
  process.exit(exitCode);
}

main();
